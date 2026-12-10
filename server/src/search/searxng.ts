/// SearXNG did not answer, or answered with an error.
export class SearchUnavailable extends Error {
  constructor(detail: string) {
    super('The search engines did not answer. Try again in a moment; this request was not charged.');
    this.name = 'SearchUnavailable';
    this.cause = detail;
  }
}

export type SearxngOptions = {
  readonly count: number;
  /// A SearXNG language code ("en", "hi", "all").
  readonly language: string;
  readonly safesearch: 0 | 1 | 2;
  readonly page: number;
  readonly timeRange: 'day' | 'week' | 'month' | 'year' | null;
  /// SearXNG categories, comma separated ("general", "news", "images").
  readonly categories: string | null;
  /// Which result addresses to keep, applied before counting, such as a domain filter.
  readonly keep?: (url: string) => boolean;
};

export type SearxngResult = {
  readonly title: string;
  readonly url: string;
  readonly content: string;
  readonly engines: ReadonlyArray<string>;
  readonly publishedDate: string | null;
  /// SearXNG's own relevance score: higher is better, comparable only within one search.
  readonly score: number;
  /// The picture itself, for an image search.
  readonly imageUrl: string | null;
};

type SearxngPayload = {
  results?: ReadonlyArray<{
    title?: string;
    url?: string;
    content?: string;
    engines?: string[];
    publishedDate?: string | null;
    score?: number;
    img_src?: string;
  }>;
  /// Engines that failed this search, with why: a timeout, a captcha, a refusal.
  unresponsive_engines?: ReadonlyArray<readonly [string, string]>;
};

/// SearXNG's JSON API (https://docs.searxng.org/dev/search_api.html). The instance should be
/// private: reachable by this server only, with `json` among its formats.
export class SearxngClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs = 12_000,
  ) {}

  async search(query: string, options: SearxngOptions): Promise<ReadonlyArray<SearxngResult>> {
    const url = new URL('/search', this.baseUrl);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    url.searchParams.set('language', options.language);
    url.searchParams.set('safesearch', String(options.safesearch));
    url.searchParams.set('pageno', String(options.page));
    if (options.timeRange !== null) {
      url.searchParams.set('time_range', options.timeRange);
    }
    if (options.categories !== null) {
      url.searchParams.set('categories', options.categories);
    }
    const payload = await this.payload(url);
    const seen = new Set<string>();
    return (payload.results ?? [])
      .filter((result): result is typeof result & { url: string } => typeof result.url === 'string' && /^https?:\/\//.test(result.url))
      .filter((result) => options.keep === undefined || options.keep(result.url))
      .filter((result) => {
        // The same page found by two engines, with or without a trailing slash or fragment.
        const key = result.url.replace(/#.*$/, '').replace(/\/$/, '');
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      })
      .slice(0, options.count)
      .map((result) => ({
        title: (result.title ?? result.url).slice(0, 300),
        url: result.url,
        content: (result.content ?? '').slice(0, 1_000),
        engines: result.engines ?? [],
        publishedDate: result.publishedDate ?? null,
        score: typeof result.score === 'number' && Number.isFinite(result.score) ? result.score : 0,
        imageUrl: typeof result.img_src === 'string' && /^https:\/\//.test(result.img_src) ? result.img_src : null,
      }));
  }

  /// SearXNG answers 200 with no results both when nothing matched and when its engines failed.
  /// The second is an outage, not an answer: it is tried once more, then reported as unavailable,
  /// so the caller is not charged and can tell it from "nothing found".
  private async payload(url: URL, attempts = 2): Promise<SearxngPayload> {
    for (let attempt = 1; ; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetcher(url, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (cause) {
        throw new SearchUnavailable(cause instanceof Error ? cause.message : 'unreachable');
      }
      if (!response.ok) {
        throw new SearchUnavailable(`status ${response.status}`);
      }
      const payload = (await response.json().catch(() => null)) as SearxngPayload | null;
      if (payload === null) {
        throw new SearchUnavailable('not JSON');
      }
      const failed = payload.unresponsive_engines ?? [];
      if ((payload.results ?? []).length > 0 || failed.length === 0) {
        return payload;
      }
      if (attempt >= attempts) {
        throw new SearchUnavailable(`every engine failed: ${failed.map(([engine, reason]) => `${engine} (${reason})`).join(', ')}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}
