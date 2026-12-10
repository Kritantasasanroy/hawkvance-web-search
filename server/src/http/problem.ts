import type { FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { AccountRefused, AccountSuspended, CreditLimitReached } from '../accounts/accounts.js';
import { IdentityRejected } from '../identity/identity-verifier.js';
import { KeyRejected, TooManyWrongKeys } from '../accounts/api-keys.js';
import { SearchUnavailable } from '../search/searxng.js';

/// A thing that was not found, or that belongs to someone else (the same answer, on purpose).
export class NotFound extends Error {
  constructor(what: string) {
    super(`No such ${what}.`);
    this.name = 'NotFound';
  }
}

export class Forbidden extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Forbidden';
  }
}

/// Every failure as one JSON shape: `{ "error": { "code", "message" } }`, so callers handle all
/// refusals the same way. Anything unexpected is a 500 that says nothing about the inside.
export class HttpProblem {
  private constructor(
    readonly statusCode: number,
    readonly code: string,
    readonly message: string,
    readonly retryAfterSeconds?: number,
  ) {}

  static from(cause: unknown): HttpProblem {
    if (cause instanceof ZodError) {
      const issue = cause.issues[0];
      const where = issue === undefined || issue.path.length === 0 ? '' : `${issue.path.join('.')}: `;
      return new HttpProblem(400, 'invalid_request', `${where}${issue?.message ?? 'the request is not valid'}`);
    }
    if (cause instanceof IdentityRejected) {
      return new HttpProblem(401, 'sign_in_required', cause.message);
    }
    if (cause instanceof KeyRejected) {
      return new HttpProblem(401, 'invalid_api_key', cause.message);
    }
    if (cause instanceof TooManyWrongKeys) {
      return new HttpProblem(429, 'rate_limited', cause.message, cause.retryAfterSeconds);
    }
    if (cause instanceof CreditLimitReached) {
      return new HttpProblem(429, 'credit_limit', cause.message, cause.retryAfterSeconds);
    }
    if (cause instanceof AccountSuspended) {
      return new HttpProblem(403, 'account_suspended', cause.message);
    }
    if (cause instanceof Forbidden) {
      return new HttpProblem(403, 'forbidden', cause.message);
    }
    if (cause instanceof AccountRefused) {
      return new HttpProblem(409, 'refused', cause.message);
    }
    if (cause instanceof NotFound) {
      return new HttpProblem(404, 'not_found', cause.message);
    }
    if (cause instanceof SearchUnavailable) {
      return new HttpProblem(502, 'search_failed', cause.message);
    }
    return new HttpProblem(500, 'internal_error', 'Something went wrong on our side. Try again.');
  }

  send(reply: FastifyReply): FastifyReply {
    if (this.retryAfterSeconds !== undefined) {
      reply.header('retry-after', String(this.retryAfterSeconds));
    }
    return reply
      .code(this.statusCode)
      .header('cache-control', 'no-store')
      .send({ error: { code: this.code, message: this.message } });
  }
}
