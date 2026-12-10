<div align="center">

<img src="web/public/logo.png" alt="" width="72" height="72" />

# HawkVance Web Search

**An open-source web search API for LLMs and AI agents.**
Search the open web and read pages as clean text, with API keys, credits and a web console, on your own server.

[![CI](https://github.com/Kritantasasanroy/hawkvance-web-search/actions/workflows/ci.yml/badge.svg)](https://github.com/Kritantasasanroy/hawkvance-web-search/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-b8791f.svg)](LICENSE)
[![Node 22](https://img.shields.io/badge/node-22-339933.svg)](.nvmrc)

[Hosted version](https://websearchtool.hawkvance.in) · [API reference](docs/api.md) · [Self-hosting](docs/self-hosting.md) · [Security](docs/security.md)

</div>

---

HawkVance Web Search puts a private [SearXNG](https://github.com/searxng/searxng) metasearch engine
behind a clean JSON API in the shape AI tools already expect, the same request and response
fields as Tavily's search API. Your model asks a question; the API asks several search engines at
once, merges and scores the results, optionally reads the top pages, and hands back structured
JSON with titles, links, extracts and page text.

```bash
curl -s https://websearchtool.hawkvance.in/v1/search \
  -H "Authorization: Bearer $HAWKVANCE_SEARCH_KEY" \
  -H "Content-Type: application/json" \
  -d '{"query": "latest RBI repo rate decision", "topic": "news", "max_results": 5}'
```

```json
{
  "query": "latest RBI repo rate decision",
  "results": [
    {
      "title": "RBI Monetary Policy Statement …",
      "url": "https://www.rbi.org.in/…",
      "content": "The Monetary Policy Committee …",
      "score": 1,
      "published_date": "2026-12-05",
      "engines": ["duckduckgo", "brave"]
    }
  ],
  "images": [],
  "response_time": 0.43,
  "usage": { "credits": 1, "remaining": 99 }
}
```

## Features

- **Web search** with relevance scores from 0 to 1, news mode, time ranges, language, safe
  search, paging, and sites to include or exclude.
- **Page reading.** `search_depth: "advanced"` returns the readable text of the top pages, and
  `POST /v1/extract` reads up to ten addresses. Scripts, menus, headers and footers are left out.
- **Made for LLMs.** A ready-made tool schema and handler for function calling (OpenAI-style,
  Anthropic tool use, LangChain, LlamaIndex and others). See [docs/api.md](docs/api.md#using-it-as-a-tool-for-an-llm).
- **API keys and credits.** People register, make up to ten keys, and share a daily and monthly
  allowance (1,000 a day and 3,000 a month by default). Chosen addresses can be unlimited.
- **Web console.** Usage with a 30-day chart, key management (shown once, renamed, revoked), a
  playground for search and extract, the API reference, and an admin view to suspend accounts.
- **Built against abuse.** Per-key rate limits, credits taken atomically before the work, a cap on
  new accounts per network, refusal of made-up keys, and page reading that cannot reach private
  networks or cloud metadata services. Details in [docs/security.md](docs/security.md).
- **Private by design.** Requests are counted, never stored: no query, no address read and no
  result is kept. Keys are stored only as SHA-256 hashes.
- **Easy to run.** One `docker compose up` brings up PostgreSQL, SearXNG, the API and the console.

## Quick start (self-hosted)

You need Docker with Compose.

```bash
git clone https://github.com/Kritantasasanroy/hawkvance-web-search.git
cd hawkvance-web-search
cp .env.example .env
# Fill in the three secrets, for example with: openssl rand -hex 32
docker compose up -d --build
```

Open http://localhost:8080. Without an identity provider the console's sign-in is off, so make a
key from the command line:

```bash
docker compose exec server node dist/cli/create-key.js --email you@example.com --name "My agent"
```

Then search:

```bash
curl -s http://localhost:8080/v1/search -H "X-API-Key: hvs_…" -d '{"query": "SearXNG"}' -H "Content-Type: application/json"
```

To let people register and manage their own keys in the console, connect an Amazon Cognito user
pool. [docs/self-hosting.md](docs/self-hosting.md) walks through it, along with production
advice.

## How it works

```mermaid
flowchart LR
    caller["Your program or agent"] -- "API key" --> web
    browser["Console in a browser"] -- "sign-in (Cognito)" --> web
    subgraph host["Your server"]
        web["nginx: console + /v1 proxy"] --> server["API server (Node, Fastify)"]
        server --> pg[("PostgreSQL: accounts, key hashes, daily counts")]
        server --> searxng["SearXNG (private)"]
        server -- "page reader, public addresses only" --> internet
    end
    searxng --> engines["Search engines"]
    internet["Public web pages"]
```

1. A request arrives with a key. The key's hash is looked up, and the account's credits are taken
   in one locked transaction, before any work is done.
2. The query, with any site filters, goes to the private SearXNG, which asks several engines at
   once and merges their answers. The server drops duplicates and anything outside the filters,
   and scales the scores to 0–1.
3. For an advanced search, the top five pages are fetched through the guarded page reader and
   reduced to text.
4. The answer goes back with what is left of the allowance. If the engines failed, the credits are
   refunded.

More in [docs/architecture.md](docs/architecture.md).

## Credits

| Request | Credits |
| --- | --- |
| Basic search | 1 |
| Advanced search, or `include_raw_content` | 2 |
| Extract, per 5 addresses | 1 |
| A search that fails on the server's side | refunded |

Limits, rate limits and unlimited addresses are all settings. See [docs/configuration.md](docs/configuration.md).

## Project layout

```
server/    API server: Fastify, Drizzle ORM, PostgreSQL, zod, jose (TypeScript)
web/       Web console: React and Vite, served by nginx
searxng/   SearXNG image and settings
docs/      API reference, self-hosting, configuration, architecture, security
```

## Development

```bash
pnpm install
cp server/.env.example server/.env   # point DATABASE_URL at a PostgreSQL you can use
pnpm --filter ./server dev           # API on :3000 (needs a SearXNG; see CONTRIBUTING.md)
pnpm --filter ./web dev              # console on :5175, /v1 passed to :3000
pnpm test                            # server tests need TEST_DATABASE_URL
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full set-up and the conventions.

## Built by

[Kritanta Sasan Roy](https://www.linkedin.com/in/kritantasasanroy/), founder of
[HawkVance AI](https://hawkvance.in). GitHub: [@Kritantasasanroy](https://github.com/Kritantasasanroy).
Write to kritanta@hawkvance.in. Also from HawkVance: [Squiggly](https://squiggly.hawkvance.in).

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and our
[Code of Conduct](CODE_OF_CONDUCT.md) first. To report a vulnerability, follow
[SECURITY.md](SECURITY.md) rather than opening a public issue.

## Acknowledgements

Search is powered by [SearXNG](https://github.com/searxng/searxng), the free metasearch engine
(AGPL-3.0, used as a separate service and not modified here). The API's request shape follows
[Tavily](https://tavily.com)'s so existing integrations move over easily; this project is not
affiliated with Tavily.

## License

[MIT](LICENSE) © 2026 HawkVance. The licence covers the code. The HawkVance name and logo are
HawkVance's; if you run a public copy, please give it your own name (`SITE_NAME`) and logo
(`web/public/logo.png`).
