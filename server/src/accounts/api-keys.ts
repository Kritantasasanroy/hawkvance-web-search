import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { apiKeys } from '../db/schema.js';

export class KeyRejected extends Error {
  constructor() {
    super('That API key is not valid. Send it as "Authorization: Bearer <key>" or "X-API-Key: <key>".');
    this.name = 'KeyRejected';
  }
}

/// One address has sent too many wrong keys lately, and is refused for a while without a lookup.
export class TooManyWrongKeys extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('Too many wrong API keys from this address. Try again later.');
    this.name = 'TooManyWrongKeys';
  }
}

/// A key that checked out, and the account it draws on.
export type ActiveKey = { readonly id: string; readonly accountId: string };

const keyPrefix = 'hvs_';

/// API keys. A key is `hvs_` and 32 random bytes; only its SHA-256 is stored, which is enough
/// because a key with that much entropy cannot be found from its hash.
export class ApiKeys {
  constructor(private readonly database: Database) {}

  static hash(key: string): string {
    return createHash('sha256').update(key, 'utf8').digest('hex');
  }

  static generate(): string {
    return `${keyPrefix}${randomBytes(32).toString('base64url')}`;
  }

  /// What the console shows of a key: enough to tell keys apart, far too little to use.
  static prefixOf(key: string): string {
    return key.slice(0, keyPrefix.length + 6);
  }

  /// The key a request carries, in `X-API-Key` or `Authorization: Bearer`, or ''.
  static fromHeaders(headers: Record<string, string | string[] | undefined>): string {
    const header = headers['x-api-key'];
    if (typeof header === 'string' && header.trim().length > 0) {
      return header.trim();
    }
    const authorization = headers.authorization;
    if (typeof authorization !== 'string') {
      return '';
    }
    return /^Bearer\s+/i.test(authorization) ? authorization.replace(/^Bearer\s+/i, '').trim() : '';
  }

  async authenticate(key: string): Promise<ActiveKey> {
    if (!key.startsWith(keyPrefix) || key.length > 200) {
      throw new KeyRejected();
    }
    const [row] = await this.database.drizzle
      .select({ id: apiKeys.id, accountId: apiKeys.accountId })
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, ApiKeys.hash(key)), isNull(apiKeys.revokedAt)))
      .limit(1);
    if (row === undefined) {
      throw new KeyRejected();
    }
    return row;
  }

  /// Notes that a key was used: when, and one more request.
  async touch(id: string, moment: Date): Promise<void> {
    await this.database.drizzle
      .update(apiKeys)
      .set({ lastUsedAt: moment, totalRequests: sql`${apiKeys.totalRequests} + 1` })
      .where(eq(apiKeys.id, id));
  }
}

/// Counts wrong keys per address in this process. The per-key rate limit is keyed by the key the
/// caller sends, so without this, making up a new key for every request would get around it.
export class WrongKeyGuard {
  private readonly failures = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly allowed = 20,
    private readonly windowMs = 10 * 60 * 1000,
    private readonly tracked = 50_000,
  ) {}

  check(address: string, now = Date.now()): void {
    const entry = this.failures.get(address);
    if (entry !== undefined && entry.until > now && entry.count >= this.allowed) {
      throw new TooManyWrongKeys(Math.ceil((entry.until - now) / 1000));
    }
  }

  failed(address: string, now = Date.now()): void {
    const entry = this.failures.get(address);
    if (entry !== undefined && entry.until > now) {
      entry.count += 1;
      return;
    }
    this.failures.delete(address);
    const oldest = this.failures.keys().next();
    if (this.failures.size >= this.tracked && oldest.done !== true) {
      // A Map keeps insertion order, so the first address is the one seen longest ago.
      this.failures.delete(oldest.value);
    }
    this.failures.set(address, { count: 1, until: now + this.windowMs });
  }
}
