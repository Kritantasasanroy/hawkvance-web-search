import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Accounts, type Account } from '../accounts/accounts.js';
import { ApiKeys, KeyRejected, WrongKeyGuard, type ActiveKey } from '../accounts/api-keys.js';
import { Forbidden, HttpProblem, NotFound } from '../http/problem.js';
import { bearerToken, type IdentityVerifier } from '../identity/identity-verifier.js';
import { SearchUnavailable } from '../search/searxng.js';
import { extractRequestSchema, searchRequestSchema, SearchService } from '../search/search-service.js';

const nameSchema = z.object({ name: z.string().trim().min(1).max(60) });
const idSchema = z.object({ id: z.string().uuid() });
const suspendSchema = z.object({ reason: z.string().trim().min(1).max(300).nullable() });

// The largest request body these routes accept; a search or ten addresses is far less.
const bodyLimit = 16_384;

export type SearchRoutesDependencies = {
  readonly accounts: Accounts;
  readonly keys: ApiKeys;
  readonly service: SearchService;
  /// Null when no identity provider is configured: then only the key routes exist.
  readonly verifier: IdentityVerifier | null;
  readonly adminEmails: ReadonlyArray<string>;
  readonly requestsPerMinute: number;
};

/// Who pays for a request: an account, through one of its keys or signed in to the console.
type Payer = { readonly account: Account; readonly key: ActiveKey | null };

/// The HTTP API:
///
///   POST /v1/search, POST /v1/extract, GET /v1/usage      with an API key
///   /v1/account…                                           the console, signed in
///   /v1/admin/accounts…                                    administrators, signed in
///
/// Requests are counted, never stored: no query, no address and no result is kept.
export class SearchRoutes {
  private readonly wrongKeys = new WrongKeyGuard();

  constructor(private readonly dependencies: SearchRoutesDependencies) {}

  register(server: FastifyInstance): void {
    const perMinute = this.dependencies.requestsPerMinute;
    const keyed = {
      bodyLimit,
      config: {
        rateLimit: {
          max: perMinute,
          timeWindow: '1 minute',
          // Per key, so one busy program does not use up everyone's allowance behind one address.
          keyGenerator: (request: FastifyRequest) => {
            const key = ApiKeys.fromHeaders(request.headers);
            return key.length > 0 ? `key:${ApiKeys.hash(key)}` : `ip:${request.ip}`;
          },
        },
      },
    };
    server.get('/v1/search', keyed, async (request, reply) => this.withKey(request, reply, (payer) => this.search(payer, request.query)));
    server.post('/v1/search', keyed, async (request, reply) => this.withKey(request, reply, (payer) => this.search(payer, request.body)));
    server.post('/v1/extract', keyed, async (request, reply) => this.withKey(request, reply, (payer) => this.extract(payer, request.body)));
    server.get('/v1/usage', keyed, async (request, reply) =>
      this.withKey(request, reply, async (payer) => ({ allowance: await this.dependencies.accounts.allowance(payer.account, new Date()) })),
    );

    if (this.dependencies.verifier === null) {
      return;
    }
    const accounts = this.dependencies.accounts;
    const signedIn = { bodyLimit, config: { rateLimit: { max: perMinute, timeWindow: '1 minute' } } };
    server.get('/v1/account', signedIn, async (request, reply) =>
      this.withAccount(request, reply, async (account) => {
        const moment = new Date();
        const [allowance, history, keys] = await Promise.all([
          accounts.allowance(account, moment),
          accounts.history(account.id, moment),
          accounts.keys(account.id),
        ]);
        return { user: { email: account.email, unlimited: account.unlimited, admin: this.isAdmin(account) }, allowance, history, keys };
      }),
    );
    server.post('/v1/account/keys', signedIn, async (request, reply) =>
      this.withAccount(request, reply, async (account) => accounts.createKey(account, nameSchema.parse(request.body).name), 201),
    );
    server.patch('/v1/account/keys/:id', signedIn, async (request, reply) =>
      this.withAccount(request, reply, async (account) => {
        const { id } = idSchema.parse(request.params);
        if (!(await accounts.renameKey(account.id, id, nameSchema.parse(request.body).name))) {
          throw new NotFound('key');
        }
        return { keys: await accounts.keys(account.id) };
      }),
    );
    server.post('/v1/account/keys/:id/revoke', signedIn, async (request, reply) =>
      this.withAccount(request, reply, async (account) => {
        const { id } = idSchema.parse(request.params);
        if (!(await accounts.revokeKey(account.id, id, new Date()))) {
          throw new NotFound('key');
        }
        return { keys: await accounts.keys(account.id) };
      }),
    );
    // The console's playground: the same search, paid from the same allowance, signed in rather
    // than with a key, so trying the API never means pasting a key into a web page.
    server.post('/v1/account/search', signedIn, async (request, reply) =>
      this.withAccount(request, reply, async (account) => this.search({ account, key: null }, request.body)),
    );
    server.post('/v1/account/extract', signedIn, async (request, reply) =>
      this.withAccount(request, reply, async (account) => this.extract({ account, key: null }, request.body)),
    );

    server.get('/v1/admin/accounts', signedIn, async (request, reply) =>
      this.withAdmin(request, reply, async () => ({ accounts: await accounts.list(new Date()) })),
    );
    server.post('/v1/admin/accounts/:id/suspend', signedIn, async (request, reply) =>
      this.withAdmin(request, reply, async (admin) => {
        const { id } = idSchema.parse(request.params);
        const { reason } = suspendSchema.parse(request.body);
        if (!(await accounts.suspend(id, reason, new Date()))) {
          throw new NotFound('account');
        }
        request.log.info({ admin: admin.email, account: id, action: reason === null ? 'restore' : 'suspend', reason }, 'account status changed');
        return { accounts: await accounts.list(new Date()) };
      }),
    );
  }

  private isAdmin(account: Account): boolean {
    return this.dependencies.adminEmails.includes(account.email.toLowerCase());
  }

  private async search(payer: Payer, input: unknown): Promise<unknown> {
    const wanted = searchRequestSchema.parse(input ?? {});
    const credits = SearchService.creditsFor(wanted);
    const charged = await this.charge(payer, credits);
    try {
      const answer = await this.dependencies.service.search(wanted);
      return { ...answer, usage: { credits, remaining: charged } };
    } catch (cause) {
      if (cause instanceof SearchUnavailable) {
        await this.dependencies.accounts.refund(payer.account.id, credits, new Date()).catch(() => undefined);
      }
      throw cause;
    }
  }

  private async extract(payer: Payer, input: unknown): Promise<unknown> {
    const { urls } = extractRequestSchema.parse(input ?? {});
    const credits = SearchService.creditsForExtract(urls.length);
    const charged = await this.charge(payer, credits);
    const answer = await this.dependencies.service.extract(urls);
    return { ...answer, usage: { credits, remaining: charged } };
  }

  /// Takes the credits before the work, so two requests at once cannot both run on the last one.
  private async charge(payer: Payer, credits: number): Promise<number | null> {
    const moment = new Date();
    const allowance = await this.dependencies.accounts.spend(payer.account.id, credits, moment);
    if (payer.key !== null) {
      await this.dependencies.keys.touch(payer.key.id, moment);
    }
    return allowance.remaining;
  }

  private async withKey(request: FastifyRequest, reply: FastifyReply, handle: (payer: Payer) => Promise<unknown>): Promise<FastifyReply> {
    try {
      this.wrongKeys.check(request.ip);
      const key = await this.dependencies.keys.authenticate(ApiKeys.fromHeaders(request.headers)).catch((cause: unknown) => {
        if (cause instanceof KeyRejected) {
          this.wrongKeys.failed(request.ip);
        }
        throw cause;
      });
      const account = await this.dependencies.accounts.find(key.accountId);
      if (account === null) {
        throw new KeyRejected();
      }
      return SearchRoutes.send(reply, await handle({ account, key }));
    } catch (cause) {
      return SearchRoutes.fail(request, reply, cause);
    }
  }

  private async withAccount(
    request: FastifyRequest,
    reply: FastifyReply,
    handle: (account: Account) => Promise<unknown>,
    status = 200,
  ): Promise<FastifyReply> {
    try {
      const verifier = this.dependencies.verifier;
      if (verifier === null) {
        throw new NotFound('route');
      }
      const identity = await verifier.verify(bearerToken(request.headers.authorization));
      const account = await this.dependencies.accounts.signedIn(identity, request.ip, new Date());
      return SearchRoutes.send(reply.code(status), await handle(account));
    } catch (cause) {
      return SearchRoutes.fail(request, reply, cause);
    }
  }

  private async withAdmin(request: FastifyRequest, reply: FastifyReply, handle: (admin: Account) => Promise<unknown>): Promise<FastifyReply> {
    return this.withAccount(request, reply, async (account) => {
      if (!this.isAdmin(account)) {
        throw new Forbidden('This needs an administrator.');
      }
      return handle(account);
    });
  }

  private static send(reply: FastifyReply, body: unknown): FastifyReply {
    const remaining = (body as { usage?: { remaining?: number | null } } | null)?.usage?.remaining;
    if (typeof remaining === 'number') {
      reply.header('x-credits-remaining', String(remaining));
    }
    return reply.header('cache-control', 'no-store').send(body);
  }

  private static fail(request: FastifyRequest, reply: FastifyReply, cause: unknown): FastifyReply {
    const problem = HttpProblem.from(cause);
    if (problem.statusCode >= 500) {
      request.log.error({ err: cause }, 'request failed');
    }
    return problem.send(reply);
  }
}
