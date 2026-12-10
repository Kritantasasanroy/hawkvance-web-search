# Security

This page describes what the service defends against and how. To report a problem, see
[SECURITY.md](../SECURITY.md).

## Threats and defences

| Threat | Defence |
| --- | --- |
| **Server-side request forgery**: making the server fetch its own network, the cloud metadata service (169.254.169.254) or other containers | Only `http`/`https` on ports 80 and 443, no credentials in URLs. Every connection uses a DNS lookup that refuses private, loopback, link-local, CGNAT, multicast and reserved ranges, IPv4-mapped IPv6 included, at connection time (so DNS rebinding fails). Redirects are re-checked, at most 3. 3 MB and 10 s per page, measured after decompression. |
| **Stolen or leaked keys** | Keys are 256-bit random and stored only as SHA-256; the database alone cannot be used to call the API. A key is shown once and can be revoked at once. Keys and tokens are redacted from logs. |
| **Guessing keys / getting round per-key limits with made-up keys** | An address sending 20 wrong keys in 10 minutes is refused for the rest of the window, before any database lookup. |
| **Overspending credits with parallel requests** | Credits are checked and taken in one transaction with the account row locked. Tested with requests racing for the last credits. |
| **Farming free allowances** | At most 3 new accounts per network address per 24 hours (configurable), counted with a keyed hash of the address. Email must be verified before an account exists. |
| **Claiming someone else's unlimited or admin email** | Tokens with `email_verified` other than true are refused. With Cognito, email changes count only after the new address is verified. Emails are compared exactly. |
| **Forged or misdirected tokens** | Signature against the provider's keys (RS256/ES256 only), issuer, audience, expiry (30 s tolerance), and `token_use` = `id` when present. Access tokens and tokens for other apps are refused. |
| **Flooding** | Per-key and per-address rate limits; 16 KB request bodies; at most 10 addresses to extract and 30 domain filters. |
| **Cross-site scripting and clickjacking in the console** | CSP with `script-src 'self'`, no inline scripts, `connect-src` limited to the API and Cognito, `frame-ancestors 'none'`, `form-action 'none'`, `object-src 'none'`. React escapes all text. |
| **Address spoofing behind proxies** | `X-Forwarded-For` is trusted only for the configured number of hops (`TRUSTED_PROXY_HOPS`). |
| **Information leaks in errors** | One error shape; unexpected errors return a plain 500 and are logged on the server only. A key or account that belongs to someone else answers like one that does not exist. |
| **Privacy** | No query, address read or result is stored or logged. |

## Known limits

- The wrong-key guard and the rate limits are kept in each server process's memory. With several
  server instances, each enforces them separately; put a shared limit at your proxy or firewall
  if you scale out.
- The cap on new accounts counts accounts this server opened. It does not limit sign-up attempts
  at the identity provider; a web application firewall in front can.
- The refresh token is kept in the browser's local storage, protected by the CSP. A browser
  extension with access to the page can read it; signing out revokes it.
- Page text comes from other people's websites. Treat it as untrusted input to your model: it may
  contain instructions written to manipulate an LLM (prompt injection).
