import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import zlib from 'node:zlib';

/// A page that could not be read, said in words a caller can show.
export class PageUnreadable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PageUnreadable';
  }
}

export type ReadPage = { readonly url: string; readonly title: string; readonly content: string };

/// Addresses a page may never be fetched from: this machine, the private network the API runs
/// in (including the cloud's metadata service at 169.254.169.254 and the container agent at
/// 169.254.170.2), and every reserved range. Without this, "read this page" is a way to make the
/// server fetch its own internals for a stranger.
const forbidden = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  forbidden.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  forbidden.addSubnet(network, prefix, 'ipv6');
}

export const NetworkGuard = {
  /// True for an address no request may reach. An IPv4 address written as IPv6 (::ffff:10.0.0.1)
  /// is judged as the IPv4 address it is.
  isForbidden(address: string): boolean {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped?.[1] !== undefined) {
      return forbidden.check(mapped[1], 'ipv4');
    }
    const family = isIP(address);
    if (family === 0) {
      return true;
    }
    return forbidden.check(address, family === 4 ? 'ipv4' : 'ipv6');
  },

  /// Checks a URL before anything is sent: http or https, the standard port, no credentials, and
  /// a host that is not a forbidden address written out.
  check(raw: string): URL {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new PageUnreadable('That is not a web address.');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new PageUnreadable('Only http and https addresses can be read.');
    }
    if (url.username !== '' || url.password !== '') {
      throw new PageUnreadable('Addresses with a user name or password cannot be read.');
    }
    if (url.port !== '' && url.port !== '80' && url.port !== '443') {
      throw new PageUnreadable('Only the standard web ports can be read.');
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
      throw new PageUnreadable('That address is not on the public internet.');
    }
    if (isIP(host) !== 0 && NetworkGuard.isForbidden(host)) {
      throw new PageUnreadable('That address is not on the public internet.');
    }
    return url;
  },

  /// The DNS lookup every connection uses: it refuses a name that resolves to a forbidden
  /// address. Checked when connecting, so a name cannot pass one check and then point elsewhere.
  lookup: ((hostname: string, options: object, callback: (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error !== null) {
        callback(error, '', 0);
        return;
      }
      const list = addresses as LookupAddress[];
      if (list.length === 0 || list.some((entry) => NetworkGuard.isForbidden(entry.address))) {
        callback(Object.assign(new Error('forbidden address'), { code: 'EFORBIDDEN' }), '', 0);
        return;
      }
      if ((options as { all?: boolean }).all === true) {
        callback(null, list);
        return;
      }
      const first = list[0] as LookupAddress;
      callback(null, first.address, first.family);
    });
  }) as unknown as LookupFunction,
};

const largestPage = 3 * 1024 * 1024;
const longestText = 60_000;

/// Reads public web pages as text, for /v1/extract and for searches that ask for page contents.
export class PageReader {
  constructor(
    private readonly timeoutMs = 10_000,
    private readonly redirects = 3,
    private readonly userAgent = 'HawkVanceWebSearch/0.1 (+https://github.com/Kritantasasanroy/hawkvance-web-search)',
  ) {}

  async read(raw: string): Promise<ReadPage> {
    let url = NetworkGuard.check(raw);
    for (let hop = 0; hop <= this.redirects; hop += 1) {
      const response = await this.get(url);
      if (response.status >= 300 && response.status < 400 && response.location !== null) {
        // Every hop is checked again: a public page may redirect to a private address.
        url = NetworkGuard.check(new URL(response.location, url).toString());
        continue;
      }
      if (response.status >= 400) {
        throw new PageUnreadable(`The page answered with status ${response.status}.`);
      }
      const type = response.contentType.toLowerCase();
      const text = response.body.toString('utf8');
      if (type.includes('text/html') || type.includes('application/xhtml')) {
        return { url: url.toString(), ...PageText.fromHtml(text) };
      }
      if (type.startsWith('text/') || type.includes('json') || type.includes('xml')) {
        return { url: url.toString(), title: '', content: PageText.tidy(text).slice(0, longestText) };
      }
      throw new PageUnreadable('That page is not text or HTML.');
    }
    throw new PageUnreadable('The page redirected too many times.');
  }

  private get(url: URL): Promise<{ status: number; location: string | null; contentType: string; body: Buffer }> {
    return new Promise((resolveRead, rejectRead) => {
      // The socket timeout below only catches silence; this catches a page that trickles in.
      const deadline = setTimeout(() => {
        request.destroy();
        reject(new PageUnreadable('The page took too long to answer.'));
      }, this.timeoutMs);
      const resolve = (value: { status: number; location: string | null; contentType: string; body: Buffer }) => {
        clearTimeout(deadline);
        resolveRead(value);
      };
      const reject = (reason: PageUnreadable) => {
        clearTimeout(deadline);
        rejectRead(reason);
      };
      const client = url.protocol === 'https:' ? https : http;
      const request = client.request(
        url,
        {
          method: 'GET',
          lookup: NetworkGuard.lookup,
          timeout: this.timeoutMs,
          headers: {
            'user-agent': this.userAgent,
            accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
            'accept-encoding': 'gzip, deflate, br',
            'accept-language': 'en;q=0.9,*;q=0.5',
          },
        },
        (response) => {
          const status = response.statusCode ?? 0;
          const location = typeof response.headers.location === 'string' ? response.headers.location : null;
          if (status >= 300 && status < 400) {
            response.resume();
            resolve({ status, location, contentType: '', body: Buffer.alloc(0) });
            return;
          }
          const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase();
          const stream =
            encoding === 'gzip'
              ? response.pipe(zlib.createGunzip())
              : encoding === 'deflate'
                ? response.pipe(zlib.createInflate())
                : encoding === 'br'
                  ? response.pipe(zlib.createBrotliDecompress())
                  : response;
          const chunks: Buffer[] = [];
          let size = 0;
          stream.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > largestPage) {
              request.destroy();
              reject(new PageUnreadable('The page is too large to read.'));
              return;
            }
            chunks.push(chunk);
          });
          stream.on('end', () =>
            resolve({ status, location, contentType: String(response.headers['content-type'] ?? ''), body: Buffer.concat(chunks) }),
          );
          stream.on('error', () => reject(new PageUnreadable('The page could not be read.')));
        },
      );
      request.on('timeout', () => {
        request.destroy();
        reject(new PageUnreadable('The page took too long to answer.'));
      });
      request.on('error', (error: NodeJS.ErrnoException) =>
        reject(
          new PageUnreadable(
            error.code === 'EFORBIDDEN' ? 'That address is not on the public internet.' : 'The page could not be reached.',
          ),
        ),
      );
      request.end();
    });
  }
}

const entities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  reg: '®',
  rupee: '₹',
};

/// The readable text of an HTML page: its title, and the article or main part when it has one,
/// without scripts, styles, navigation, headers and footers.
export const PageText = {
  fromHtml(html: string): { title: string; content: string } {
    const title = PageText.decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    // Repeated until nothing changes, so removing one comment or block cannot leave the pieces
    // of another behind ("<!<!-- -->-- …").
    let body = html;
    for (let pass = 0; pass < 5; pass += 1) {
      const cleaner = body
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(script|style|noscript|svg|template|iframe|canvas|form|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');
      if (cleaner === body) {
        break;
      }
      body = cleaner;
    }
    const main = /<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(body)?.[2];
    if (main !== undefined && main.replace(/<[^>]+>/g, '').trim().length > 400) {
      body = main;
    }
    const text = body
      .replace(/<(br|hr)\b[^>]*>/gi, '\n')
      .replace(/<\/?(p|div|section|article|main|li|ul|ol|h[1-6]|tr|table|blockquote|pre|figure|figcaption|dd|dt)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    return { title: title.slice(0, 300), content: PageText.tidy(PageText.decode(text)).slice(0, longestText) };
  },

  decode(text: string): string {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name.startsWith('#x') || name.startsWith('#X')) {
        const code = Number.parseInt(name.slice(2), 16);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
      }
      if (name.startsWith('#')) {
        const code = Number.parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
      }
      return entities[name.toLowerCase()] ?? whole;
    });
  },

  tidy(text: string): string {
    return text
      .replace(/\r/g, '')
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  },
};
