import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { buildApp } from '../src/app.js';
import { Configuration } from '../src/config.js';
import { Database } from '../src/db/client.js';
import { migrateDatabase } from '../src/db/migrate.js';
import { IdentityVerifier } from '../src/identity/identity-verifier.js';
import type { PageReader } from '../src/search/page-reader.js';
import { SearxngClient } from '../src/search/searxng.js';

type SigningKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

export const issuer = 'https://identity.test/pool';
export const audience = 'web-search-test';

/// Signs ID tokens with a local RSA key and hands the app the matching key set, so sign-in is
/// verified for real, offline.
export class TestIdentity {
  private constructor(
    private readonly privateKey: SigningKey,
    readonly verifier: IdentityVerifier,
  ) {}

  static async create(): Promise<TestIdentity> {
    const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
    const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' };
    return new TestIdentity(privateKey, new IdentityVerifier(createLocalJWKSet({ keys: [jwk] }), issuer, audience));
  }

  token(
    sub: string,
    email: string,
    options: { emailVerified?: boolean | string; audience?: string; issuer?: string; tokenUse?: string; key?: SigningKey } = {},
  ): Promise<string> {
    return new SignJWT({ email, email_verified: options.emailVerified ?? true, token_use: options.tokenUse ?? 'id' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setSubject(sub)
      .setIssuer(options.issuer ?? issuer)
      .setAudience(options.audience ?? audience)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(options.key ?? this.privateKey);
  }
}

/// SearXNG as it answers: JSON, with a duplicate and a link that is not a web page.
export class FakeSearxng {
  readonly asked: URL[] = [];
  failing = false;

  readonly client = new SearxngClient('http://searxng.test', (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    this.asked.push(url);
    if (this.failing) {
      return new Response('down', { status: 503 });
    }
    return Response.json({
      results: [
        { title: 'Rust', url: 'https://www.rust-lang.org/', content: 'A language', engines: ['duckduckgo'], score: 4 },
        { title: 'Rust again', url: 'https://www.rust-lang.org', content: 'dup', engines: ['brave'], score: 3 },
        { title: 'Mail', url: 'mailto:someone@example.com', content: '' },
        { title: 'Book', url: 'https://doc.rust-lang.org/book/', content: 'The book', publishedDate: '2026-01-01', score: 2 },
      ],
    });
  }) as typeof fetch);
}

export const fakePageReader = (read: string[]) =>
  ({
    async read(url: string) {
      const { NetworkGuard } = await import('../src/search/page-reader.js');
      NetworkGuard.check(url);
      read.push(url);
      return { url, title: 'A page', content: `Text of ${url}` };
    },
  }) as unknown as PageReader;

export type Harness = {
  readonly app: FastifyInstance;
  readonly database: Database;
  readonly identity: TestIdentity;
  readonly searxng: FakeSearxng;
  readonly read: string[];
  reset(): Promise<void>;
  close(): Promise<void>;
};

export async function startHarness(overrides: Record<string, string> = {}): Promise<Harness> {
  const configuration = Configuration.from({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://hawkvance:hawkvance_local_dev@localhost:5433/websearch_test',
    ADDRESS_HASH_SECRET: 'test-secret-of-sixteen-chars',
    ADMIN_EMAILS: 'admin@example.com',
    UNLIMITED_EMAILS: 'owner@example.com',
    ...overrides,
  });
  const database = Database.connect(configuration.environment.DATABASE_URL, 4);
  await migrateDatabase(database);
  const identity = await TestIdentity.create();
  const searxng = new FakeSearxng();
  const read: string[] = [];
  const app = await buildApp(configuration, database, { searxng: searxng.client, pageReader: fakePageReader(read), verifier: identity.verifier });
  await app.ready();
  return {
    app,
    database,
    identity,
    searxng,
    read,
    async reset() {
      await database.drizzle.execute(sql`truncate table usage_days, api_keys, accounts cascade`);
      searxng.asked.length = 0;
      searxng.failing = false;
      read.length = 0;
    },
    async close() {
      await app.close();
      await database.close();
    },
  };
}
