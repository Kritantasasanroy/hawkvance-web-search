import { apiBase } from '../api.js';
import { Code } from '../components.js';
import { Samples } from '../samples.js';
import { Site, useMeta } from '../site.js';

/// The public docs page.
export function DocsPage(): JSX.Element {
  return (
    <div className="docs">
      <DocsBody />
    </div>
  );
}

/// The API reference, shared by the public page and the console.
export function DocsBody(): JSX.Element {
  const meta = useMeta();
  const { daily, monthly } = meta.allowance;
  return (
    <article className="prose">
      <h1>API reference</h1>
      <p>
        Base address <code>{apiBase}</code>. Send your key as <code>Authorization: Bearer hvs_…</code> or <code>X-API-Key: hvs_…</code>.
        Bodies are JSON. Every answer carries <code>usage</code>, and the header <code>X-Credits-Remaining</code> when you have a limit.
      </p>
      <p className="muted">
        Keep keys on a server or in an environment variable. A key in a web page or a public repository can be copied and used up by
        anyone; if that happens, revoke it in the console and make a new one.
      </p>

      <h2 id="search">POST /v1/search</h2>
      <p>Searches the web. <code>GET /v1/search?q=…</code> works too, with the same fields as query parameters.</p>
      <table className="table">
        <thead>
          <tr><th>Field</th><th>Type</th><th>What it does</th></tr>
        </thead>
        <tbody>
          <tr><td><code>query</code> (or <code>q</code>)</td><td>string, required</td><td>What to search for, up to 400 characters.</td></tr>
          <tr><td><code>search_depth</code></td><td><code>basic</code> | <code>advanced</code></td><td><code>advanced</code> also reads the top 5 pages and returns their text as <code>raw_content</code>. 2 credits.</td></tr>
          <tr><td><code>topic</code></td><td><code>general</code> | <code>news</code></td><td><code>news</code> searches news sources only.</td></tr>
          <tr><td><code>max_results</code> (or <code>count</code>)</td><td>1–20, default 5</td><td>How many results to return.</td></tr>
          <tr><td><code>time_range</code></td><td><code>day</code> | <code>week</code> | <code>month</code> | <code>year</code></td><td>Only pages from that period. <code>d</code>, <code>w</code>, <code>m</code>, <code>y</code> also work.</td></tr>
          <tr><td><code>include_domains</code></td><td>list of up to 10</td><td>Only results from these sites (and their subdomains).</td></tr>
          <tr><td><code>exclude_domains</code></td><td>list of up to 20</td><td>Never results from these sites.</td></tr>
          <tr><td><code>include_raw_content</code></td><td>boolean</td><td>Page text without the rest of an advanced search. 2 credits.</td></tr>
          <tr><td><code>include_images</code></td><td>boolean</td><td>Up to 5 related images in <code>images</code>.</td></tr>
          <tr><td><code>language</code></td><td><code>all</code> or a code</td><td>For example <code>en</code>, <code>hi</code>, <code>ta</code>, <code>bn</code>, <code>en-IN</code>.</td></tr>
          <tr><td><code>safe_search</code></td><td>0 | 1 | 2</td><td>Off, moderate (default) or strict.</td></tr>
          <tr><td><code>page</code></td><td>1–5</td><td>The next page of results.</td></tr>
        </tbody>
      </table>
      <Code samples={Samples.search()} />
      <h3>Response</h3>
      <pre className="answer">
        <code>{`{
  "query": "latest RBI repo rate decision",
  "results": [
    {
      "title": "…",
      "url": "https://…",
      "content": "A short extract from the page",
      "score": 0.92,                       // relevance within this search, 0 to 1
      "published_date": "2026-12-05",      // or null
      "engines": ["duckduckgo", "brave"],
      "raw_content": "Full page text …"     // advanced or include_raw_content only; null if unreadable
    }
  ],
  "images": [{ "url": "…", "description": "…", "source": "…" }],
  "response_time": 1.24,
  "usage": { "credits": 1, "remaining": 99 }   // remaining is null when unlimited
}`}</code>
      </pre>

      <h2 id="extract">POST /v1/extract</h2>
      <p>
        Reads up to 10 pages and returns each one&apos;s title and readable text, without menus, scripts and footers. 1 credit for every 5
        addresses. Pages that cannot be read come back in <code>failed_results</code> with the reason.
      </p>
      <Code samples={Samples.extract()} />
      <pre className="answer">
        <code>{`{
  "results": [{ "url": "…", "title": "…", "raw_content": "…" }],
  "failed_results": [{ "url": "…", "error": "That address is not on the public internet." }],
  "response_time": 2.1,
  "usage": { "credits": 1, "remaining": 98 }
}`}</code>
      </pre>

      <h2 id="usage">GET /v1/usage</h2>
      <p>Your allowance and what is left, without spending a credit.</p>
      <pre className="answer">
        <code>{`{ "allowance": { "unlimited": false, "daily": ${daily}, "monthly": ${monthly}, "usedToday": 12, "usedThisMonth": 80, "remaining": ${daily - 12} } }`}</code>
      </pre>

      <h2 id="llm">Using it as a tool for an LLM</h2>
      <p>
        Describe the search to your model as a tool, run the tool call with the handler, and return the text to the model. The model then
        answers from the results and can cite the links.
      </p>
      <Code samples={Samples.tool()} />

      <h2 id="credits">Credits and limits</h2>
      <ul>
        <li>{daily} credits a day (resets at midnight UTC) and {monthly} a month (resets on the 1st), shared by all your keys.</li>
        <li>Basic search 1 credit; advanced search or page text 2; extract 1 per 5 addresses.</li>
        <li>A search that fails on our side is refunded.</li>
        <li>Up to {meta.requestsPerMinute} requests a minute per key, and {meta.keysPerAccount} active keys per account.</li>
      </ul>

      <h2 id="errors">Errors</h2>
      <p>Errors are JSON: <code>{'{ "error": { "code": "…", "message": "…" } }'}</code>.</p>
      <table className="table">
        <thead>
          <tr><th>Status</th><th>Code</th><th>Meaning</th></tr>
        </thead>
        <tbody>
          <tr><td>400</td><td><code>invalid_request</code></td><td>A field is missing or out of range; the message says which.</td></tr>
          <tr><td>401</td><td><code>invalid_api_key</code></td><td>No key, a wrong key, or a revoked key.</td></tr>
          <tr><td>401</td><td><code>sign_in_required</code></td><td>The console&apos;s sign-in has expired; sign in again.</td></tr>
          <tr><td>403</td><td><code>account_suspended</code></td><td>The account was suspended for misuse.</td></tr>
          <tr><td>429</td><td><code>credit_limit</code></td><td>The daily or monthly credits are used up. <code>Retry-After</code> says when they come back.</td></tr>
          <tr><td>429</td><td><code>rate_limited</code></td><td>More than {meta.requestsPerMinute} requests in a minute, or too many wrong keys. Slow down and retry.</td></tr>
          <tr><td>502</td><td><code>search_failed</code></td><td>The search engines did not answer. Try again; it was not charged.</td></tr>
        </tbody>
      </table>

      <h2 id="privacy">Privacy</h2>
      <p>
        We count your requests per day to enforce the allowance. We do not store what you search for, the addresses you read, or the
        results. Your key is stored only as a hash. The server is <a href={Site.repository}>open source</a>, so you can check.
      </p>
    </article>
  );
}
