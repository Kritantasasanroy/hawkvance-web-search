# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The default allowance is now 1,000 credits a day and 3,000 a month (was 100 and 300).
- A search where every engine failed is asked once more, then returns `502 search_failed` and is
  refunded, instead of an empty list that was charged.
- Pages behind a bot check, a sign-in wall or a 401/403/429/451, and pages with almost no text
  without JavaScript, are reported as failures instead of returned as content.
- Brave, Bing and Yahoo are on in the bundled SearXNG settings beside DuckDuckGo, and
  `SEARXNG_CONTACT_URL` sets the contact Wikipedia and Wikidata require.

### Added

- Extract reads PDFs (from their text layer) and decodes pages in the character set they declare.
- Redirects keep the cookies a site sets, so sites that set a cookie and redirect no longer loop.

## [0.1.0] - 2026-12-10

First public release.

### Added

- `POST /v1/search` (and `GET`): web search through a private SearXNG, with relevance scores,
  news mode, time ranges, language, safe search, paging, domain filters, images, and page text
  for advanced searches.
- `POST /v1/extract`: the readable text of up to ten pages.
- `GET /v1/usage` and `GET /v1/meta`.
- Accounts through any OpenID Connect provider's ID tokens (the console signs in with Amazon
  Cognito), with API keys stored as SHA-256 hashes, daily and monthly credits, unlimited
  addresses and administrators set by configuration.
- `create-key` command for running without an identity provider.
- Web console: home page, registration and sign-in, usage, keys, playground, docs and admin.
- Defences: per-key rate limits, credits taken under a row lock, refunds when search fails, a cap
  on new accounts per network, a block on addresses that send many wrong keys, and a page reader
  that refuses private, loopback, link-local and reserved addresses at connection time.
- Docker Compose set-up with PostgreSQL, SearXNG, the server and nginx.

[Unreleased]: https://github.com/Kritantasasanroy/hawkvance-web-search/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Kritantasasanroy/hawkvance-web-search/releases/tag/v0.1.0
