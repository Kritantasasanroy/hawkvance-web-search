# Configuration

The server reads its settings from environment variables and checks them all at start; a wrong
value stops it with a message naming the variable. An empty value counts as unset.

## Server

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL connection string. PostgreSQL 13 or newer. |
| `ADDRESS_HASH_SECRET` | required | At least 16 characters. Keys the hash of the network address an account was opened from, so the address cannot be recovered. |
| `SEARXNG_URL` | `http://localhost:8888` | The private SearXNG instance. |
| `SEARXNG_CONTACT_URL` | this repository | Given to SearXNG (Docker Compose): a page or `mailto:` where search engines can reach you. Wikipedia and Wikidata need one. |
| `HOST`, `PORT` | `0.0.0.0`, `3000` | Where the server listens. |
| `TRUSTED_PROXY_HOPS` | `0` | Proxies in front of the server (nginx, a load balancer, a CDN). Set it exactly, or every caller will look like the proxy, or callers can fake their address. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Keys and tokens are redacted from logs. |
| `DATABASE_POOL_SIZE` | `10` | Connections to PostgreSQL. |

## Sign-in

| Variable | Default | Meaning |
| --- | --- | --- |
| `OIDC_ISSUER` | unset | The identity provider's issuer, for example `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_AbCdEf123`. |
| `OIDC_AUDIENCE` | unset | The app client ID the console signs in with. |
| `OIDC_JWKS_URL` | `<issuer>/.well-known/jwks.json` | Where the provider publishes its signing keys. |

Set `OIDC_ISSUER` and `OIDC_AUDIENCE` together, or neither. Without them the console's account
pages are off, and keys are made with `create-key`.

## Policy

| Variable | Default | Meaning |
| --- | --- | --- |
| `DAILY_CREDITS` | `1000` | Credits per account per UTC day. |
| `MONTHLY_CREDITS` | `3000` | Credits per account per UTC month. |
| `UNLIMITED_EMAILS` | none | Comma-separated. Accounts with these verified emails have no credit limit. |
| `ADMIN_EMAILS` | none | Comma-separated. These verified emails see the Admin tab and its routes. |
| `MAX_KEYS_PER_ACCOUNT` | `10` | Active keys an account may hold. |
| `NEW_ACCOUNTS_PER_ADDRESS_PER_DAY` | `3` | New accounts one network address may open in 24 hours. |
| `REQUESTS_PER_MINUTE` | `60` | Per key on the key routes; per address elsewhere. |
| `CONTACT_EMAIL` | unset | Shown to suspended accounts and in the console. |

Emails are compared exactly, after lower-casing: `you+test@example.com` is not `you@example.com`.

## Web console (build time)

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_COGNITO_REGION` | `us-east-1` | The Cognito user pool's region. |
| `VITE_COGNITO_CLIENT_ID` | unset | The app client ID (the same as `OIDC_AUDIENCE`). Unset turns sign-in off in the console. |
| `VITE_SITE_NAME` | `HawkVance Web Search` | Shown in the header and the title. |
| `VITE_CONTACT_EMAIL` | unset | Shown in the footer. |
| `VITE_REPOSITORY_URL` | this repository | The GitHub link. |

With Docker Compose, set `COGNITO_REGION`, `OIDC_AUDIENCE`, `SITE_NAME` and `CONTACT_EMAIL` in
`.env`, and they reach both the server and the console.
