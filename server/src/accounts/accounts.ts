import { createHmac } from 'node:crypto';
import { and, asc, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { AllowancePolicy } from '../config.js';
import type { Database } from '../db/client.js';
import { accounts, apiKeys, usageDays } from '../db/schema.js';
import type { Identity } from '../identity/identity-verifier.js';
import { ApiKeys } from './api-keys.js';

export class CreditLimitReached extends Error {
  readonly retryAfterSeconds: number;

  constructor(period: 'day' | 'month', limit: number, moment: Date) {
    super(
      period === 'day'
        ? `You have used your ${limit} credits for today. They come back at midnight UTC.`
        : `You have used your ${limit} credits for this month. They come back on the 1st (UTC).`,
    );
    this.name = 'CreditLimitReached';
    const reset =
      period === 'day'
        ? Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate() + 1)
        : Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth() + 1, 1);
    this.retryAfterSeconds = Math.ceil((reset - moment.getTime()) / 1000);
  }
}

export class AccountSuspended extends Error {
  constructor(contact: string | undefined) {
    super(`This account has been suspended.${contact === undefined ? '' : ` Write to ${contact} if you think this is a mistake.`}`);
    this.name = 'AccountSuspended';
  }
}

export class AccountRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountRefused';
  }
}

export type Account = {
  readonly id: string;
  readonly email: string;
  readonly unlimited: boolean;
  readonly suspendedAt: Date | null;
};

export type Allowance = {
  readonly unlimited: boolean;
  readonly daily: number | null;
  readonly monthly: number | null;
  readonly usedToday: number;
  readonly usedThisMonth: number;
  /// What can still be spent now: the smaller of what is left today and this month.
  readonly remaining: number | null;
};

export type KeySummary = {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
  readonly revokedAt: Date | null;
  readonly totalRequests: number;
};

export type AccountListing = Account & {
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly usedThisMonth: number;
  readonly activeKeys: number;
  readonly suspendedReason: string | null;
};

const day = (moment: Date): string => moment.toISOString().slice(0, 10);
const monthStart = (moment: Date): string => `${moment.toISOString().slice(0, 7)}-01`;
const dayMs = 24 * 60 * 60 * 1000;

/// The accounts, their keys and their credits.
export class Accounts {
  constructor(
    private readonly database: Database,
    private readonly policy: AllowancePolicy,
    private readonly addressSecret: string,
    private readonly contact?: string,
  ) {}

  /// A keyed hash of a network address: enough to count new accounts per address, not enough to
  /// get the address back (a plain hash of an IPv4 address can be reversed by trying them all).
  addressHash(address: string): string {
    return createHmac('sha256', this.addressSecret).update(address, 'utf8').digest('hex');
  }

  isUnlimited(email: string): boolean {
    return this.policy.unlimitedEmails.includes(email.trim().toLowerCase());
  }

  /// The account behind a verified sign-in, opened on first use. The email, and with it the
  /// unlimited flag, is refreshed from the verified token every time.
  async signedIn(identity: Identity, address: string, moment: Date): Promise<Account> {
    const unlimited = this.isUnlimited(identity.email);
    const [existing] = await this.database.drizzle
      .update(accounts)
      .set({ email: identity.email, unlimited, lastSeenAt: moment })
      .where(eq(accounts.subject, identity.subject))
      .returning();
    if (existing !== undefined) {
      if (existing.suspendedAt !== null) {
        throw new AccountSuspended(this.contact);
      }
      return existing;
    }

    const from = this.addressHash(address);
    const [recent] = await this.database.drizzle
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(accounts)
      .where(and(eq(accounts.createdFrom, from), gte(accounts.createdAt, new Date(moment.getTime() - dayMs))));
    if (!unlimited && (recent?.count ?? 0) >= this.policy.newAccountsPerAddressPerDay) {
      throw new AccountRefused('Too many new accounts were opened from this network today. Try again tomorrow.');
    }
    const [made] = await this.database.drizzle
      .insert(accounts)
      .values({ subject: identity.subject, email: identity.email, unlimited, createdFrom: from, createdAt: moment, lastSeenAt: moment })
      .onConflictDoUpdate({ target: accounts.subject, set: { lastSeenAt: moment } })
      .returning();
    if (made === undefined) {
      throw new Error('The account was not stored.');
    }
    return made;
  }

  /// An account for a key made from the command line, with no identity provider: its subject is
  /// `local:<email>`.
  async local(email: string, moment: Date): Promise<Account> {
    const normalised = email.trim().toLowerCase();
    const [row] = await this.database.drizzle
      .insert(accounts)
      .values({ subject: `local:${normalised}`, email: normalised, unlimited: this.isUnlimited(normalised), createdAt: moment, lastSeenAt: moment })
      .onConflictDoUpdate({ target: accounts.subject, set: { unlimited: this.isUnlimited(normalised) } })
      .returning();
    if (row === undefined) {
      throw new Error('The account was not stored.');
    }
    return row;
  }

  async find(id: string): Promise<Account | null> {
    const [row] = await this.database.drizzle.select().from(accounts).where(eq(accounts.id, id)).limit(1);
    return row ?? null;
  }

  async allowance(account: Account, moment: Date): Promise<Allowance> {
    const [usage] = await this.database.drizzle
      .select({
        today: sql<number>`coalesce(sum(${usageDays.credits}) filter (where ${usageDays.day} = ${day(moment)}), 0)`.mapWith(Number),
        month: sql<number>`coalesce(sum(${usageDays.credits}), 0)`.mapWith(Number),
      })
      .from(usageDays)
      .where(and(eq(usageDays.accountId, account.id), gte(usageDays.day, monthStart(moment))));
    return this.allowanceOf(account.unlimited, usage?.today ?? 0, usage?.month ?? 0);
  }

  allowanceOf(unlimited: boolean, usedToday: number, usedThisMonth: number): Allowance {
    if (unlimited) {
      return { unlimited, daily: null, monthly: null, usedToday, usedThisMonth, remaining: null };
    }
    const { daily, monthly } = this.policy;
    const remaining = Math.max(0, Math.min(daily - usedToday, monthly - usedThisMonth));
    return { unlimited, daily, monthly, usedToday, usedThisMonth, remaining };
  }

  /// Takes `credits` from the account's allowance, or refuses. The account's row is locked for
  /// the check and the write, so requests arriving together cannot both take the last credits.
  async spend(accountId: string, credits: number, moment: Date): Promise<Allowance> {
    return this.database.drizzle.transaction(async (tx) => {
      const [account] = await tx.select().from(accounts).where(eq(accounts.id, accountId)).for('update');
      if (account === undefined || account.suspendedAt !== null) {
        throw new AccountSuspended(this.contact);
      }
      const [usage] = await tx
        .select({
          today: sql<number>`coalesce(sum(${usageDays.credits}) filter (where ${usageDays.day} = ${day(moment)}), 0)`.mapWith(Number),
          month: sql<number>`coalesce(sum(${usageDays.credits}), 0)`.mapWith(Number),
        })
        .from(usageDays)
        .where(and(eq(usageDays.accountId, accountId), gte(usageDays.day, monthStart(moment))));
      const today = usage?.today ?? 0;
      const month = usage?.month ?? 0;
      if (!account.unlimited) {
        if (today + credits > this.policy.daily) {
          throw new CreditLimitReached('day', this.policy.daily, moment);
        }
        if (month + credits > this.policy.monthly) {
          throw new CreditLimitReached('month', this.policy.monthly, moment);
        }
      }
      await tx
        .insert(usageDays)
        .values({ accountId, day: day(moment), credits, requests: 1 })
        .onConflictDoUpdate({
          target: [usageDays.accountId, usageDays.day],
          set: { credits: sql`${usageDays.credits} + ${credits}`, requests: sql`${usageDays.requests} + 1` },
        });
      return this.allowanceOf(account.unlimited, today + credits, month + credits);
    });
  }

  /// Gives credits back when the search itself failed: people pay for answers, not for outages.
  async refund(accountId: string, credits: number, moment: Date): Promise<void> {
    await this.database.drizzle
      .update(usageDays)
      .set({ credits: sql`greatest(${usageDays.credits} - ${credits}, 0)` })
      .where(and(eq(usageDays.accountId, accountId), eq(usageDays.day, day(moment))));
  }

  /// Credits per day for the last `days` days, oldest first, for the usage chart.
  async history(accountId: string, moment: Date, days = 30): Promise<ReadonlyArray<{ day: string; credits: number; requests: number }>> {
    const from = new Date(moment.getTime() - (days - 1) * dayMs);
    const rows = await this.database.drizzle
      .select({ day: usageDays.day, credits: usageDays.credits, requests: usageDays.requests })
      .from(usageDays)
      .where(and(eq(usageDays.accountId, accountId), gte(usageDays.day, day(from))))
      .orderBy(asc(usageDays.day));
    const byDay = new Map(rows.map((row) => [row.day, row]));
    return Array.from({ length: days }, (_, index) => {
      const date = day(new Date(from.getTime() + index * dayMs));
      const row = byDay.get(date);
      return { day: date, credits: row?.credits ?? 0, requests: row?.requests ?? 0 };
    });
  }

  async keys(accountId: string): Promise<ReadonlyArray<KeySummary>> {
    return this.database.drizzle
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        prefix: apiKeys.prefix,
        createdAt: apiKeys.createdAt,
        lastUsedAt: apiKeys.lastUsedAt,
        revokedAt: apiKeys.revokedAt,
        totalRequests: apiKeys.totalRequests,
      })
      .from(apiKeys)
      .where(eq(apiKeys.accountId, accountId))
      .orderBy(desc(apiKeys.createdAt));
  }

  /// Makes a key and returns it in full: the only time the whole key exists outside the
  /// caller's hands.
  async createKey(account: Account, name: string): Promise<{ key: string; summary: KeySummary }> {
    return this.database.drizzle.transaction(async (tx) => {
      // Locked, so two requests at once cannot both make the last key allowed.
      await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, account.id)).for('update');
      const [active] = await tx
        .select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(apiKeys)
        .where(and(eq(apiKeys.accountId, account.id), isNull(apiKeys.revokedAt)));
      if ((active?.count ?? 0) >= this.policy.keysPerAccount) {
        throw new AccountRefused(`You can have ${this.policy.keysPerAccount} keys at once. Revoke one you no longer use first.`);
      }
      const key = ApiKeys.generate();
      const [row] = await tx
        .insert(apiKeys)
        .values({ accountId: account.id, name, prefix: ApiKeys.prefixOf(key), keyHash: ApiKeys.hash(key) })
        .returning();
      if (row === undefined) {
        throw new Error('The key was not stored.');
      }
      const { id, prefix, createdAt, lastUsedAt, revokedAt, totalRequests } = row;
      return { key, summary: { id, name: row.name, prefix, createdAt, lastUsedAt, revokedAt, totalRequests } };
    });
  }

  /// Revokes one of the account's own keys; another account's key is as good as not there.
  async revokeKey(accountId: string, keyId: string, moment: Date): Promise<boolean> {
    const updated = await this.database.drizzle
      .update(apiKeys)
      .set({ revokedAt: moment })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.accountId, accountId), isNull(apiKeys.revokedAt)))
      .returning({ id: apiKeys.id });
    return updated.length > 0;
  }

  async renameKey(accountId: string, keyId: string, name: string): Promise<boolean> {
    const updated = await this.database.drizzle
      .update(apiKeys)
      .set({ name })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.accountId, accountId)))
      .returning({ id: apiKeys.id });
    return updated.length > 0;
  }

  /// For administrators: the most recently seen accounts, with this month's credits.
  async list(moment: Date, limit = 500): Promise<ReadonlyArray<AccountListing>> {
    return this.database.drizzle
      .select({
        id: accounts.id,
        email: accounts.email,
        unlimited: accounts.unlimited,
        suspendedAt: accounts.suspendedAt,
        suspendedReason: accounts.suspendedReason,
        createdAt: accounts.createdAt,
        lastSeenAt: accounts.lastSeenAt,
        usedThisMonth: sql<number>`coalesce((select sum(u.credits) from ${usageDays} u where u.account_id = ${accounts.id} and u.day >= ${monthStart(moment)}), 0)`.mapWith(Number),
        activeKeys: sql<number>`(select count(*) from ${apiKeys} k where k.account_id = ${accounts.id} and k.revoked_at is null)`.mapWith(Number),
      })
      .from(accounts)
      .orderBy(desc(accounts.lastSeenAt))
      .limit(limit);
  }

  /// Suspends an account with a reason, or restores it with null. Its keys stop at once.
  async suspend(id: string, reason: string | null, moment: Date): Promise<boolean> {
    const updated = await this.database.drizzle
      .update(accounts)
      .set(reason === null ? { suspendedAt: null, suspendedReason: null } : { suspendedAt: moment, suspendedReason: reason })
      .where(eq(accounts.id, id))
      .returning({ id: accounts.id });
    return updated.length > 0;
  }
}
