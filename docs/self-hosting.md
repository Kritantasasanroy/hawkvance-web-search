# Self-hosting

This guide takes you from a fresh server to a working, safe deployment.

## 1. Run the stack

On a Linux server with Docker and Compose:

```bash
git clone https://github.com/Kritantasasanroy/hawkvance-web-search.git
cd hawkvance-web-search
cp .env.example .env
for name in POSTGRES_PASSWORD SEARXNG_SECRET ADDRESS_HASH_SECRET; do
  sed -i "s/^$name=.*/$name=$(openssl rand -hex 32)/" .env
done
docker compose up -d --build
curl -s http://localhost:8080/health
```

The console is on port 8080 (`PORT` in `.env`). Only nginx publishes a port; PostgreSQL,
SearXNG and the API server are reachable only inside the Docker network. Keep it that way.

## 2. Make a key

```bash
docker compose exec server node dist/cli/create-key.js --email you@example.com --name "My agent"
```

That is enough for your own programs. Read on to let other people register.

## 3. Let people register (Amazon Cognito)

The console signs people in with an Amazon Cognito user pool. The server itself accepts ID tokens
from any OpenID Connect provider, so other providers need only a different sign-in page in
`web/src/session.ts`.

1. Create a user pool (or use one you have) with:
   - email as the sign-in name, and email verification by code;
   - "Keep original attribute value active when an update is pending" on for email, so an email
     change counts only once the new address is verified;
   - a minimum password length you are happy with.
2. Add an app client:
   - **no client secret** (the console is a static page);
   - auth flows `ALLOW_USER_PASSWORD_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH`;
   - write access to the `email` attribute (sign-up sends it; without this every registration is
     refused), read access to `email` and `email_verified`;
   - "prevent user existence errors" on, and token revocation on.
3. In `.env`:

   ```bash
   OIDC_ISSUER=https://cognito-idp.<region>.amazonaws.com/<user pool id>
   OIDC_AUDIENCE=<app client id>
   COGNITO_REGION=<region>
   ADMIN_EMAILS=you@example.com
   ```

4. `docker compose up -d --build` again; the console now offers Register and Sign in.

Cognito's default email sender is limited to a few messages a day. For real use, connect it to
Amazon SES.

## 4. Put HTTPS in front

Run a TLS-terminating proxy (Caddy, Traefik, nginx, or a CDN) in front of port 8080, and set
`TRUSTED_PROXY_HOPS` to the number of proxies in front of the server: 1 for the bundled nginx,
plus one for each proxy you add. With a CDN in front of a load balancer in front of nginx, that is
3. Getting this wrong either makes every caller look like the proxy (one rate limit for
everyone) or lets callers fake their address.

A minimal Caddy example:

```
search.example.com {
    reverse_proxy localhost:8080
}
```

## 5. Production checklist

- [ ] The three secrets in `.env` are long and random, and `.env` is readable only by you.
- [ ] Only the proxy is reachable from the internet. PostgreSQL and SearXNG are not published.
- [ ] `TRUSTED_PROXY_HOPS` matches your proxies.
- [ ] HTTPS everywhere, with HSTS at your proxy.
- [ ] PostgreSQL is backed up (`docker compose exec postgres pg_dump -U websearch websearch`).
- [ ] `UNLIMITED_EMAILS` and `ADMIN_EMAILS` list only addresses you control.
- [ ] You watch the logs for `rate_limited` and `refused`, and suspend abusive accounts in the
      Admin tab.
- [ ] SearXNG's image tag is updated deliberately, after testing.
- [ ] For a public service with open registration, consider a web application firewall in front,
      to limit sign-up attempts per network.

## Updating

```bash
git pull
docker compose up -d --build
```

The server applies database migrations when it starts.

## Running without Docker

Build with `pnpm install && pnpm build`, run PostgreSQL and SearXNG yourself, start the server
with `node server/dist/main.js` (it reads the variables in [configuration.md](configuration.md)),
and serve `web/dist` with any web server that passes `/v1/` to the server and sends the headers in
`web/nginx.conf.template`.
