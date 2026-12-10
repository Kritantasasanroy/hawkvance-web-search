# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Report it privately through GitHub: on this repository, open **Security → Report a
vulnerability**. If you cannot use GitHub, write to **contact@hawkvance.in** with "Security" in
the subject.

Include what you found, how to reproduce it, and what an attacker could do with it. We will
acknowledge your report within 3 working days, keep you informed, and credit you in the release
notes unless you prefer otherwise. Please give us a reasonable time to fix it before you disclose
it.

## Supported versions

Security fixes go into the latest release. Run the newest version.

## Scope

In scope: this repository's server, web console and Docker set-up, including server-side request
forgery through the page reader, authentication or key bypass, credit limits that can be
overspent, and data that should not be stored or logged.

Out of scope: SearXNG itself (report to [SearXNG](https://github.com/searxng/searxng/security)),
the search engines it asks, denial of service by sheer volume, and problems that need a
misconfigured deployment (for example, publishing SearXNG or PostgreSQL to the internet).

The threat model and the defences are described in [docs/security.md](docs/security.md).
