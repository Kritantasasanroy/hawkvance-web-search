# API reference

All endpoints are under `/v1` on the server's address, for example
`https://websearchtool.hawkvance.in/v1`. Bodies are JSON.

## Authentication

Send an API key as either header:

```
Authorization: Bearer hvs_…
X-API-Key: hvs_…
```

Keep keys on a server or in an environment variable. A key in a web page or a public repository
can be copied and used up by anyone; revoke it in the console and make a new one.

Every answer carries `usage` and `Cache-Control: no-store`. When the account has a limit, the
header `X-Credits-Remaining` says what is left.

## POST /v1/search

Searches the web. `GET /v1/search?q=…` works too, with the same fields as query parameters.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `query` (or `q`) | string, 1–400 characters | required | What to search for. |
| `search_depth` | `basic` \| `advanced` | `basic` | `advanced` also reads the top 5 pages into `raw_content`. 2 credits. |
| `topic` | `general` \| `news` | `general` | `news` searches news sources. |
| `max_results` (or `count`) | 1–20 | 5 | How many results. |
| `time_range` | `day` \| `week` \| `month` \| `year` (or `d`, `w`, `m`, `y`) | any time | Only pages from that period. |
| `include_domains` | up to 10 domains | none | Only these sites and their subdomains. A list, or a comma-separated string. |
| `exclude_domains` | up to 20 domains | none | Never these sites. |
| `include_raw_content` | boolean | `false` | Page text without the rest of an advanced search. 2 credits. |
| `include_images` | boolean | `false` | Up to 5 related images in `images`. |
| `language` | `all`, `auto` or a code (`en`, `hi`, `en-IN`) | `all` | Results in that language. |
| `safe_search` (or `safesearch`) | 0, 1, 2 | 1 | Off, moderate, strict. |
| `page` | 1–5 | 1 | The next page of results. |

```json
{
  "query": "rust async runtime",
  "results": [
    {
      "title": "Tokio - An asynchronous Rust runtime",
      "url": "https://tokio.rs/",
      "content": "Tokio is an asynchronous runtime for the Rust programming language …",
      "score": 1,
      "published_date": null,
      "engines": ["duckduckgo", "brave"],
      "raw_content": "…"
    }
  ],
  "images": [{ "url": "https://…", "description": "…", "source": "https://…" }],
  "response_time": 0.84,
  "usage": { "credits": 2, "remaining": 98 }
}
```

- `score` is relevance within this search, scaled so the best result is 1.
- `raw_content` appears only for advanced searches or `include_raw_content`; it is `null` for a
  page that could not be read.
- `usage.remaining` is `null` for an unlimited account.
- `published_date` is the date the search engines report for the page, and `null` when they
  report none, which is common outside news searches.
- An empty `results` list means the engines answered and found nothing; it is charged. When the
  engines do not answer at all, the server asks once more and then returns `502 search_failed`,
  which is refunded.
- `language` steers the engines, but they decide what to return; for regional results, also put
  the place in the query ("tax slabs India").

## POST /v1/extract

Reads up to 10 public pages and returns each one's title and readable text. 1 credit for every 5
addresses.

```json
{ "urls": ["https://en.wikipedia.org/wiki/Web_search_engine"] }
```

```json
{
  "results": [{ "url": "https://en.wikipedia.org/wiki/Web_search_engine", "title": "Search engine - Wikipedia", "raw_content": "…" }],
  "failed_results": [{ "url": "http://169.254.169.254/", "error": "That address is not on the public internet." }],
  "response_time": 1.9,
  "usage": { "credits": 1, "remaining": 97 }
}
```

Only `http` and `https` on ports 80 and 443 are read; private, local and reserved addresses are
refused. Each page may be at most 3 MB and take at most 10 seconds; text is cut at 60,000
characters. PDFs are read from their text layer (scanned PDFs without one fail), and pages in
any character set the page declares (Shift_JIS, GBK, windows-1251, …) come back as UTF-8.

A page is listed in `failed_results`, with the reason, rather than returned as text, when the site
refuses automated readers (401, 403, 429 or 451), shows a bot check or a sign-in wall, or has
almost no text without JavaScript. Some large sites always do this.

## GET /v1/usage

What the key's account has used and has left. Free.

```json
{ "allowance": { "unlimited": false, "daily": 1000, "monthly": 3000, "usedToday": 12, "usedThisMonth": 80, "remaining": 988 } }
```

## GET /v1/meta

The server's limits, without a key; the console reads it.

```json
{ "signIn": true, "allowance": { "daily": 1000, "monthly": 3000 }, "keysPerAccount": 10, "requestsPerMinute": 60, "contact": null }
```

## Credits

| Request | Credits |
| --- | --- |
| Basic search | 1 |
| Advanced search, or `include_raw_content` | 2 |
| Extract, per 5 addresses | 1 |
| A search that fails on the server's side | refunded |

Credits are taken before the work, so a request refused for credits costs nothing. Days reset at
midnight UTC and months on the 1st.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "credit_limit", "message": "You have used your 1000 credits for today. They come back at midnight UTC." } }
```

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `invalid_request` | A field is missing or out of range; the message names it. |
| 401 | `invalid_api_key` | No key, a wrong key, or a revoked key. |
| 401 | `sign_in_required` | The console's sign-in is missing or has expired. |
| 403 | `account_suspended` | The account was suspended. |
| 403 | `forbidden` | An admin route, without admin rights. |
| 404 | `not_found` | No such key or account (or it is someone else's). |
| 409 | `refused` | Too many keys, or too many new accounts from one network today. |
| 429 | `credit_limit` | The daily or monthly credits are used up. `Retry-After` says when they come back. |
| 429 | `rate_limited` | Too many requests in a minute, or too many wrong keys. `Retry-After` says when to try again. |
| 502 | `search_failed` | The search engines did not answer. Not charged; try again. |

## Using it as a tool for an LLM

Describe the search to your model as a tool, run the call, and return the text.

```json
{
  "name": "web_search",
  "description": "Search the web for current information. Returns the most relevant pages with a title, URL, a short extract and a relevance score from 0 to 1.",
  "parameters": {
    "type": "object",
    "properties": {
      "query": { "type": "string", "description": "What to search for, as a person would type it." },
      "topic": { "type": "string", "enum": ["general", "news"], "description": "news for recent events." },
      "time_range": { "type": "string", "enum": ["day", "week", "month", "year"] },
      "max_results": { "type": "integer", "minimum": 1, "maximum": 10 }
    },
    "required": ["query"]
  }
}
```

```python
import os, requests

def web_search(query: str, topic: str = "general", time_range: str | None = None, max_results: int = 5) -> str:
    body = {"query": query, "topic": topic, "max_results": max_results}
    if time_range:
        body["time_range"] = time_range
    response = requests.post(
        "https://websearchtool.hawkvance.in/v1/search",
        headers={"Authorization": f"Bearer {os.environ['HAWKVANCE_SEARCH_KEY']}"},
        json=body,
        timeout=30,
    )
    if response.status_code != 200:
        return f"Search failed: {response.json()['error']['message']}"
    return "\n\n".join(
        f"[{n}] {r['title']}\n{r['url']}\n{r['content']}"
        for n, r in enumerate(response.json()["results"], start=1)
    )
```

## Console endpoints

The web console uses these with an OpenID Connect ID token (`Authorization: Bearer <id token>`).
They exist only when the server has an identity provider configured.

| Route | |
| --- | --- |
| `GET /v1/account` | The account, its allowance, 30 days of history and its keys. Opens the account on first use. |
| `POST /v1/account/keys` `{ name }` | `201 { key, summary }`. The key is shown only in this answer. |
| `PATCH /v1/account/keys/:id` `{ name }` | Rename a key. |
| `POST /v1/account/keys/:id/revoke` | Stop a key working, at once and for good. |
| `POST /v1/account/search`, `POST /v1/account/extract` | The playground: as above, signed in instead of with a key. |
| `GET /v1/admin/accounts` | Administrators: accounts with this month's credits and active keys. |
| `POST /v1/admin/accounts/:id/suspend` `{ reason }` | Administrators: suspend (a reason) or restore (`null`). |
