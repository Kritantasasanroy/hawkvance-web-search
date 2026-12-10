import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { NetworkGuard, PageReader, PageText, PageUnreadable } from '../src/search/page-reader.js';

describe('NetworkGuard', () => {
  it('refuses private, local and reserved addresses, odd ports, credentials and other schemes', () => {
    for (const address of [
      'http://127.0.0.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://169.254.170.2/v2/credentials',
      'http://10.0.4.12/',
      'http://172.20.0.1/',
      'http://192.168.1.1/',
      'http://100.64.0.1/',
      'http://0.0.0.0/',
      'http://[::1]/',
      'http://[::ffff:10.0.0.1]/',
      'http://[fd00::1]/',
      'http://[fe80::1]/',
      'http://localhost/',
      'http://printer.local/',
      'http://api.internal/',
      'https://example.com:8443/',
      'https://user:pass@example.com/',
      'file:///etc/passwd',
      'gopher://example.com/',
      'not a url',
    ]) {
      assert.throws(() => NetworkGuard.check(address), PageUnreadable, address);
    }
    assert.equal(NetworkGuard.check('https://example.com/a?b=1').hostname, 'example.com');
    assert.equal(NetworkGuard.check('http://example.com:80/').hostname, 'example.com');
  });

  it('judges an IPv4 address written as IPv6 as the IPv4 address it is', () => {
    assert.equal(NetworkGuard.isForbidden('::ffff:127.0.0.1'), true);
    assert.equal(NetworkGuard.isForbidden('::ffff:93.184.215.14'), false);
    assert.equal(NetworkGuard.isForbidden('93.184.215.14'), false);
    assert.equal(NetworkGuard.isForbidden('2606:4700::1111'), false);
    assert.equal(NetworkGuard.isForbidden('nonsense'), true);
  });

  it('refuses a public name that resolves to a private address, when connecting', async () => {
    // localtest.me is a public DNS name that resolves to 127.0.0.1.
    await assert.rejects(new PageReader(3_000).read('http://localtest.me/'), PageUnreadable);
  });
});

describe('PageReader against a local server', () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<title>Local</title><p>secret</p>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => {
    server.close();
  });

  it('never reaches it, by address or on its port', async () => {
    await assert.rejects(new PageReader().read(`http://127.0.0.1:${port}/`), PageUnreadable);
    await assert.rejects(new PageReader().read('http://127.0.0.1/'), PageUnreadable);
  });
});

describe('PageText', () => {
  it('keeps the article and drops scripts, navigation and footers', () => {
    const filler = 'Real words about the subject. '.repeat(30);
    const html = `<html><head><title>Bail &amp; you</title><script>steal()</script></head><body>
      <nav>Home | About</nav><article><h1>Bail</h1><p>${filler}</p><p>Section 480 &#8212; BNSS &#x20B9;</p></article>
      <footer>Copyright</footer></body></html>`;
    const page = PageText.fromHtml(html);
    assert.equal(page.title, 'Bail & you');
    assert.ok(page.content.startsWith('Bail\n'));
    assert.ok(page.content.includes('Section 480 — BNSS ₹'));
    for (const absent of ['steal', 'Home | About', 'Copyright']) {
      assert.ok(!page.content.includes(absent), absent);
    }
  });

  it('leaves no pieces of nested comments or scripts behind', () => {
    const page = PageText.fromHtml('<p>Before</p><!<!-- x -->-- hidden --><scr<script>x</script>ipt>alert(1)</script><p>After</p>');
    // What is left is text: no angle bracket survives, so no tag or comment marker can be rebuilt by a later reader.
    assert.ok(!/[<>]/.test(page.content), page.content);
    assert.ok(!page.content.includes('hidden') && !page.content.includes(' x '), page.content);
    assert.ok(page.content.includes('Before') && page.content.includes('After'));
  });

  it('decodes numeric entities safely', () => {
    // Out-of-range code points become a space rather than throwing; unknown names stay as written.
    assert.equal(PageText.decode('[&#0;][&#xFFFFFFF;][&#65;][&unknown;]'), '[ ][ ][A][&unknown;]');
  });

  it('reads a page in the character set it declares', () => {
    const japanese = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
    assert.equal(PageText.decodeBody(japanese, 'text/html; charset=Shift_JIS'), '日本語');
    const meta = Buffer.concat([Buffer.from('<html><head><meta charset="shift_jis"></head><body>'), japanese]);
    assert.ok(PageText.decodeBody(meta, 'text/html').endsWith('日本語'));
    assert.equal(PageText.decodeBody(Buffer.from('café'), 'text/html; charset=made-up'), 'café');
  });

  it('names bot checks and sign-in walls instead of returning them as the page', () => {
    assert.match(PageText.blocker('Just a moment...', 'Checking your browser before accessing') ?? '', /bot check/);
    assert.match(PageText.blocker('PubMed', 'Please wait while we verify you are human.') ?? '', /bot check/);
    assert.match(PageText.blocker('Login • Instagram', 'Log in to see photos and videos from friends.') ?? '', /sign in/);
    assert.equal(PageText.blocker('How captchas work', 'A long article about captcha design. '.repeat(60)), null);
    assert.equal(PageText.blocker('Rust', 'A language empowering everyone to build reliable software.'), null);
  });

  // The PDF reader needs Node 22, which the server's image runs; older Node skips it.
  it.skipIf(Number(process.versions.node.split('.')[0]) < 22)('reads the text of a PDF', async () => {
    const pdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
        '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
        '4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 20 60 Td (Hello from a PDF) Tj ET\nendstream endobj\n' +
        '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
      'latin1',
    );
    assert.equal((await PageText.fromPdf(pdf)).content, 'Hello from a PDF');
    await assert.rejects(PageText.fromPdf(Buffer.from('%PDF-1.4 not really')), PageUnreadable);
  });
});
