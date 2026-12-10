# Contributing

Thank you for helping. This guide covers setting up, the conventions the code follows, and how
changes get in.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Security problems go to [SECURITY.md](SECURITY.md), never to a public issue.
- By contributing you agree that your work is released under the [MIT licence](LICENSE), and you
  follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

You need Node.js 22 (see `.nvmrc`), pnpm 9 (`corepack enable`), and Docker.

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d      # PostgreSQL on :55432, SearXNG on :8888
cp server/.env.example server/.env
pnpm --filter ./server dev                          # API on http://localhost:3000
pnpm --filter ./web dev                             # console on http://localhost:5175
pnpm --filter ./server keys:create --email you@example.com
```

## Checks

Every pull request runs these in CI; run them before you push.

```bash
pnpm typecheck
TEST_DATABASE_URL=postgresql://websearch:websearch@localhost:55432/websearch pnpm test
pnpm build
```

The server tests run against a real PostgreSQL and sign their own ID tokens, so sign-in,
credits and key handling are tested for real. They never reach the internet, except the one
check that a public name resolving to 127.0.0.1 is refused.

## Conventions

- **TypeScript, strict.** No `any`, no non-null assertions to quiet the compiler. Validate every
  input with zod at the edge.
- **Errors are honest.** Throw a named error and map it to an HTTP status in
  `server/src/http/problem.ts`. Never swallow an error to make a test pass.
- **Small, focused changes**, each with tests for what it adds or fixes. A bug fix starts with a
  test that fails without it.
- **Comments say why**, not what. Doc comments use `///`.
- **No new dependency** without a reason in the pull request.
- **Privacy is a feature.** Do not log or store queries, page addresses or results.
- **Security-sensitive code** (`page-reader.ts`, `identity-verifier.ts`, `accounts.ts`,
  `api-keys.ts`) needs a test for each new path, and a note in the pull request on what could go
  wrong.
- Database changes: edit `server/src/db/schema.ts`, then `pnpm --filter ./server db:generate`
  and commit the generated migration.

## Commits and pull requests

- Write the subject in the imperative, under 72 characters ("Read pages with a total deadline"),
  with a body that says why.
- Keep the pull request to one change, fill in the template, and update the docs and
  `CHANGELOG.md` (under "Unreleased") when behaviour changes.
- A maintainer reviews every pull request. CI must pass before it is merged.
