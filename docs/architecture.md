# Architecture

## Pieces

| Piece | What it does |
| --- | --- |
| `web/` | The console: a static React app. It signs in with Cognito's JSON API from the browser, keeps the ID token in memory and the refresh token in local storage, and calls `/v1` on its own origin. |
| nginx | Serves the console with a strict Content Security Policy and passes `/v1/` to the server. |
| `server/` | Fastify. Verifies keys and ID tokens, keeps the credits, asks SearXNG, reads pages. |
| PostgreSQL | Three tables: `accounts`, `api_keys` (hashes only) and `usage_days` (credits and requests per account per day). |
| SearXNG | A private metasearch instance that asks several search engines and returns JSON. |

## A search, step by step

1. **Rate limit.** `@fastify/rate-limit` counts requests per key (by the key's hash), or per
   address when there is no key.
2. **Wrong-key guard.** An address that sent 20 wrong keys in the last 10 minutes is refused
   before any database lookup.
3. **Key.** The key's SHA-256 is looked up among unrevoked keys.
4. **Validation.** zod checks the body; a bad request is refused before anything is charged.
5. **Charge.** In one transaction, the account row is locked (`SELECT … FOR UPDATE`), today's and
   this month's credits are summed, the request is refused if it would pass either limit, and the
   day's row is incremented. Requests arriving together queue on the lock, so the last credit is
   spent once.
6. **Search.** The query goes to SearXNG with `site:` and `-site:` operators for the domain
   filters, and the answer is filtered again by host, de-duplicated and scored 0–1.
7. **Read** (advanced only). The top five pages go through the page reader in parallel.
8. **Answer**, with `usage`. If SearXNG failed, the credits are refunded.

## Sign-in

The console uses Cognito's `InitiateAuth`, `SignUp`, `ConfirmSignUp`, `ForgotPassword` and
`RevokeToken` directly; there is no hosted sign-in page. The server verifies each ID token's
signature against the provider's published keys, its issuer, audience and expiry, and that
`email_verified` is true. The first verified request opens the account. The email and the
unlimited flag are refreshed from the token on every request, so changing `UNLIMITED_EMAILS`
takes effect at once.

## The page reader

`server/src/search/page-reader.ts` fetches pages with Node's own `http` and `https`, never
`fetch`, so that it can pass its own DNS lookup. That lookup resolves the name and refuses the
connection if any address is private, loopback, link-local, carrier-grade NAT, multicast or
reserved, IPv4-mapped IPv6 included. Because the check happens at connection time on the address
actually used, a name cannot pass a check and then resolve elsewhere (DNS rebinding). Redirects go
through the same check, at most three times. HTML is reduced to text by removing scripts, styles,
navigation, headers, footers and forms, preferring `<article>` or `<main>` when they hold the
content.

## What is stored

| Stored | Not stored |
| --- | --- |
| Account: provider subject, email, unlimited flag, suspension, a keyed hash of the opening address | Queries |
| Key: name, first 10 characters, SHA-256, last use, request count | Addresses read |
| Credits and requests per account per day | Results or page text |
