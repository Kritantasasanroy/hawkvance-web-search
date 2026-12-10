import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { Accounts } from './accounts/accounts.js';
import { ApiKeys } from './accounts/api-keys.js';
import type { Configuration } from './config.js';
import type { Database } from './db/client.js';
import { IdentityVerifier } from './identity/identity-verifier.js';
import { SearchRoutes } from './routes/search-routes.js';
import { PageReader } from './search/page-reader.js';
import { SearxngClient } from './search/searxng.js';
import { SearchService } from './search/search-service.js';

/// What the app talks to, replaceable in tests.
export type Services = {
  readonly searxng?: SearxngClient;
  readonly pageReader?: PageReader;
  /// Null turns sign-in off even when the configuration has a provider.
  readonly verifier?: IdentityVerifier | null;
};

export async function buildApp(configuration: Configuration, database: Database, services: Services = {}): Promise<FastifyInstance> {
  const environment = configuration.environment;
  const app = Fastify({
    logger:
      environment.NODE_ENV === 'test'
        ? false
        : {
            level: environment.LOG_LEVEL,
            // The path only: a GET search carries the query in the query string, and queries are
            // never kept, in the database or in the logs. Headers (keys, tokens) are not logged.
            serializers: { req: (request: FastifyRequest) => ({ method: request.method, url: request.url.split('?')[0] ?? '' }) },
          },
    // Behind a load balancer or a proxy, the caller's own address is this many hops back.
    trustProxy: environment.TRUSTED_PROXY_HOPS === 0 ? false : (_address: string, hop: number) => hop < environment.TRUSTED_PROXY_HOPS,
    bodyLimit: 16_384,
  });

  await app.register(rateLimit, {
    max: environment.REQUESTS_PER_MINUTE,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
    // In the API's own error shape, so callers handle every refusal the same way.
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: { code: 'rate_limited', message: `Too many requests. Try again in ${context.after}.` },
    }),
  });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
  });

  const signIn = configuration.signIn;
  const verifier =
    services.verifier !== undefined
      ? services.verifier
      : signIn === null
        ? null
        : IdentityVerifier.remote(signIn.jwksUrl, signIn.issuer, signIn.audience);

  new SearchRoutes({
    accounts: new Accounts(database, configuration.allowance, environment.ADDRESS_HASH_SECRET, environment.CONTACT_EMAIL),
    keys: new ApiKeys(database),
    service: new SearchService(services.searxng ?? new SearxngClient(environment.SEARXNG_URL), services.pageReader ?? new PageReader()),
    verifier,
    adminEmails: environment.ADMIN_EMAILS,
    requestsPerMinute: environment.REQUESTS_PER_MINUTE,
  }).register(app);

  // What the web console shows before anyone signs in: the limits this server enforces.
  app.get('/v1/meta', async (_request, reply) =>
    reply.header('cache-control', 'public, max-age=300').send({
      signIn: verifier !== null,
      allowance: { daily: configuration.allowance.daily, monthly: configuration.allowance.monthly },
      keysPerAccount: configuration.allowance.keysPerAccount,
      requestsPerMinute: environment.REQUESTS_PER_MINUTE,
      contact: environment.CONTACT_EMAIL ?? null,
    }),
  );

  app.get('/health', async (_request, reply) => {
    const reachable = await database.isReachable();
    return reply.code(reachable ? 200 : 503).send({ status: reachable ? 'ok' : 'degraded', database: reachable, signIn: verifier !== null });
  });

  return app;
}
