import { z } from 'zod';
import type { SearxngClient, SearxngResult } from './searxng.js';
import { PageReader, PageUnreadable } from './page-reader.js';

const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/, 'a domain such as example.com')
  .transform((value) => value.replace(/^\*\./, ''));

const flag = z.union([z.boolean(), z.enum(['true', 'false', '1', '0']).transform((value) => value === 'true' || value === '1')]);
const list = <T extends z.ZodTypeAny>(item: T, most: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.split(',').map((part) => part.trim()).filter((part) => part.length > 0) : value),
    z.array(item).max(most),
  );

/// A search request, in the shape of Tavily's search API so existing callers move over easily.
/// `q`, `count` and `safesearch` are accepted too, the names SearXNG and Brave callers know.
export const searchRequestSchema = z
  .object({
    query: z.string().trim().min(1).max(400).optional(),
    q: z.string().trim().min(1).max(400).optional(),
    search_depth: z.enum(['basic', 'advanced']).default('basic'),
    topic: z.enum(['general', 'news']).default('general'),
    max_results: z.coerce.number().int().min(1).max(20).optional(),
    count: z.coerce.number().int().min(1).max(20).optional(),
    time_range: z.enum(['day', 'week', 'month', 'year', 'd', 'w', 'm', 'y']).optional(),
    include_domains: list(domain, 10).default([]),
    exclude_domains: list(domain, 20).default([]),
    include_raw_content: flag.default(false),
    include_images: flag.default(false),
    language: z
      .string()
      .trim()
      .regex(/^(all|auto|[a-z]{2}(-[A-Z]{2})?)$/)
      .default('all'),
    safe_search: z.coerce.number().int().min(0).max(2).optional(),
    safesearch: z.coerce.number().int().min(0).max(2).optional(),
    page: z.coerce.number().int().min(1).max(5).default(1),
  })
  .refine((request) => request.query !== undefined || request.q !== undefined, { message: 'query is required', path: ['query'] });

export type SearchRequest = z.infer<typeof searchRequestSchema>;

export const extractRequestSchema = z.object({
  urls: list(z.string().trim().url().max(2_000), 10).refine((urls) => urls.length > 0, 'give at least one address'),
});

export type SearchAnswer = {
  readonly query: string;
  readonly results: ReadonlyArray<{
    readonly title: string;
    readonly url: string;
    readonly content: string;
    readonly score: number;
    readonly published_date: string | null;
    readonly engines: ReadonlyArray<string>;
    readonly raw_content?: string | null;
  }>;
  readonly images: ReadonlyArray<{ readonly url: string; readonly description: string; readonly source: string }>;
  readonly response_time: number;
};

export type ExtractAnswer = {
  readonly results: ReadonlyArray<{ readonly url: string; readonly title: string; readonly raw_content: string }>;
  readonly failed_results: ReadonlyArray<{ readonly url: string; readonly error: string }>;
  readonly response_time: number;
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};
const within = (host: string, domains: ReadonlyArray<string>): boolean =>
  domains.some((entry) => host === entry || host.endsWith(`.${entry}`));

/// The web search tool: SearXNG for finding, the page reader for reading.
export class SearchService {
  static readonly ranges = { d: 'day', w: 'week', m: 'month', y: 'year', day: 'day', week: 'week', month: 'month', year: 'year' } as const;

  /// Pages read for a search that asks for their contents.
  static readonly pagesRead = 5;

  constructor(
    private readonly searxng: SearxngClient,
    private readonly reader: PageReader = new PageReader(),
  ) {}

  /// What a search costs: 1 credit, 2 when it also reads the pages.
  static creditsFor(request: SearchRequest): number {
    return request.search_depth === 'advanced' || request.include_raw_content ? 2 : 1;
  }

  /// What reading pages costs: 1 credit for every 5 addresses.
  static creditsForExtract(urls: number): number {
    return Math.ceil(urls / 5);
  }

  async search(request: SearchRequest): Promise<SearchAnswer> {
    const started = Date.now();
    const query = (request.query ?? request.q ?? '').trim();
    const count = request.max_results ?? request.count ?? 5;
    const timeRange = request.time_range === undefined ? null : SearchService.ranges[request.time_range];
    const include = request.include_domains;
    const exclude = request.exclude_domains;
    const sites = include.length === 0 ? '' : ` (${include.map((entry) => `site:${entry}`).join(' OR ')})`;
    const without = exclude.map((entry) => ` -site:${entry}`).join('');
    const keep = (url: string): boolean => {
      const host = hostOf(url);
      return (include.length === 0 || within(host, include)) && !within(host, exclude);
    };
    const safesearch = (request.safe_search ?? request.safesearch ?? 1) as 0 | 1 | 2;
    const language = request.language === 'auto' ? 'all' : request.language;

    const [found, pictures] = await Promise.all([
      this.searxng.search(`${query}${sites}${without}`.slice(0, 900), {
        count,
        language,
        safesearch,
        page: request.page,
        timeRange,
        categories: request.topic === 'news' ? 'news' : 'general',
        keep,
      }),
      request.include_images
        ? this.searxng
            .search(query, { count: 6, language, safesearch: safesearch === 0 ? 1 : safesearch, page: 1, timeRange: null, categories: 'images' })
            .catch(() => [] as ReadonlyArray<SearxngResult>)
        : Promise.resolve([] as ReadonlyArray<SearxngResult>),
    ]);

    const top = Math.max(...found.map((result) => result.score), 0);
    const readPages = request.search_depth === 'advanced' || request.include_raw_content;
    const contents = readPages
      ? await Promise.all(
          found.map((result, index) =>
            index < SearchService.pagesRead ? this.reader.read(result.url).then((page) => page.content).catch(() => null) : Promise.resolve(null),
          ),
        )
      : [];

    return {
      query,
      results: found.map((result, index) => ({
        title: result.title,
        url: result.url,
        content: result.content,
        // Scaled to 0–1 within this search, the way callers expect a relevance score.
        score: top > 0 ? Math.round((result.score / top) * 1000) / 1000 : Math.round((1 - index / Math.max(found.length, 1)) * 1000) / 1000,
        published_date: result.publishedDate,
        engines: result.engines,
        ...(readPages ? { raw_content: contents[index] ?? null } : {}),
      })),
      images: pictures
        .filter((picture) => picture.imageUrl !== null)
        .slice(0, 5)
        .map((picture) => ({ url: picture.imageUrl as string, description: picture.title, source: picture.url })),
      response_time: Math.round((Date.now() - started) / 10) / 100,
    };
  }

  async extract(urls: ReadonlyArray<string>): Promise<ExtractAnswer> {
    const started = Date.now();
    const unique = [...new Set(urls)];
    const settled = await Promise.all(
      unique.map((url) =>
        this.reader.read(url).then(
          (page) => ({ ok: true as const, url, page }),
          (cause: unknown) => ({ ok: false as const, url, error: cause instanceof PageUnreadable ? cause.message : 'The page could not be read.' }),
        ),
      ),
    );
    return {
      results: settled.flatMap((entry) => (entry.ok ? [{ url: entry.page.url, title: entry.page.title, raw_content: entry.page.content }] : [])),
      failed_results: settled.flatMap((entry) => (entry.ok ? [] : [{ url: entry.url, error: entry.error }])),
      response_time: Math.round((Date.now() - started) / 10) / 100,
    };
  }
}
