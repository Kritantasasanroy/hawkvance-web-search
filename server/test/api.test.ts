import assert from 'node:assert/strict';
import { generateKeyPair } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { accounts, apiKeys, usageDays } from '../src/db/schema.js';
import { startHarness, type Harness } from './harness.js';

let harness: Harness;

beforeAll(async () => {
  harness = await startHarness();
});

afterAll(async () => {
  await harness.close();
});

beforeEach(async () => {
  await harness.reset();
});

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, headers: Record<string, string> = {}, payload?: unknown, remoteAddress = '203.0.113.9') =>
  harness.app.inject({ method, url, headers, remoteAddress, ...(payload === undefined ? {} : { payload: payload as object }) });

const signIn = async (sub: string, email: string, remoteAddress = '203.0.113.9') => {
  const headers = { authorization: `Bearer ${await harness.identity.token(sub, email)}` };
  const account = await call('GET', '/v1/account', headers, undefined, remoteAddress);
  return { headers, account };
};

const makeKey = async (headers: Record<string, string>, name = 'My agent'): Promise<string> => {
  const made = await call('POST', '/v1/account/keys', headers, { name });
  assert.equal(made.statusCode, 201, made.body);
  return (made.json() as { key: string }).key;
};

const spendToday = async (email: string, credits: number) => {
  const [account] = await harness.database.drizzle.select().from(accounts).where(sql`${accounts.email} = ${email}`);
  assert.ok(account !== undefined);
  await harness.database.drizzle.insert(usageDays).values({ accountId: account.id, day: new Date().toISOString().slice(0, 10), credits, requests: credits });
};

describe('signing in', () => {
  it('opens an account with the standard allowance on first sign-in', async () => {
    const { account } = await signIn('person-1', 'asha@example.com');
    assert.equal(account.statusCode, 200);
    const body = account.json() as { user: { email: string; unlimited: boolean; admin: boolean }; allowance: { daily: number; monthly: number; remaining: number }; keys: unknown[]; history: unknown[] };
    assert.deepEqual(body.user, { email: 'asha@example.com', unlimited: false, admin: false });
    assert.equal(body.allowance.daily, 1_000);
    assert.equal(body.allowance.monthly, 30_000);
    assert.equal(body.allowance.remaining, 1_000);
    assert.deepEqual(body.keys, []);
    assert.equal(body.history.length, 30);
  });

  it('refuses tokens for another audience or issuer, forged, unverified, or not an ID token', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const bad = [
      await harness.identity.token('x', 'x@example.com', { audience: 'another-app' }),
      await harness.identity.token('x', 'x@example.com', { issuer: 'https://elsewhere.test' }),
      await harness.identity.token('x', 'x@example.com', { key: privateKey }),
      await harness.identity.token('x', 'x@example.com', { emailVerified: false }),
      await harness.identity.token('x', 'x@example.com', { emailVerified: 'false' }),
      await harness.identity.token('x', 'x@example.com', { tokenUse: 'access' }),
      'not-a-token',
    ];
    for (const token of bad) {
      const refused = await call('GET', '/v1/account', { authorization: `Bearer ${token}` });
      assert.equal(refused.statusCode, 401);
      assert.equal((refused.json() as { error: { code: string } }).error.code, 'sign_in_required');
    }
    assert.equal((await call('GET', '/v1/account')).statusCode, 401);
    assert.equal((await harness.database.drizzle.select().from(accounts)).length, 0);
  });

  it('opens at most three new accounts from one address in a day', async () => {
    for (let opened = 0; opened < 3; opened += 1) {
      assert.equal((await signIn(`burst-${opened}`, `burst${opened}@example.com`, '192.0.2.50')).account.statusCode, 200);
    }
    const fourth = await signIn('burst-3', 'burst3@example.com', '192.0.2.50');
    assert.equal(fourth.account.statusCode, 409);
    assert.equal((await signIn('burst-0', 'burst0@example.com', '192.0.2.50')).account.statusCode, 200, 'an existing account still signs in');
    const [row] = await harness.database.drizzle.select().from(accounts).limit(1);
    assert.ok(row?.createdFrom !== null && !row?.createdFrom?.includes('192.0.2.50'), 'the address is stored only as a keyed hash');
  });
});

describe('API keys', () => {
  it('shows a key once and stores only its hash', async () => {
    const { headers } = await signIn('person-2', 'ben@example.com');
    const key = await makeKey(headers);
    assert.match(key, /^hvs_[A-Za-z0-9_-]{43}$/);
    const [row] = await harness.database.drizzle.select().from(apiKeys);
    assert.ok(row !== undefined && !JSON.stringify(row).includes(key.slice(10)));
    assert.equal(row.prefix, key.slice(0, 10));
  });

  it('keeps each account to its own keys, and to ten of them', async () => {
    const asha = await signIn('person-3', 'asha3@example.com');
    const ben = await signIn('person-4', 'ben4@example.com');
    const key = await makeKey(asha.headers);
    const { keys } = (await call('GET', '/v1/account', asha.headers)).json() as { keys: Array<{ id: string }> };
    const id = keys[0]?.id ?? '';

    assert.equal((await call('POST', `/v1/account/keys/${id}/revoke`, ben.headers)).statusCode, 404);
    assert.equal((await call('PATCH', `/v1/account/keys/${id}`, ben.headers, { name: 'mine now' })).statusCode, 404);
    assert.equal((await call('PATCH', `/v1/account/keys/${id}`, asha.headers, { name: 'Renamed' })).statusCode, 200);

    assert.equal((await call('POST', `/v1/account/keys/${id}/revoke`, asha.headers)).statusCode, 200);
    assert.equal((await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'x' })).statusCode, 401);

    for (let made = 0; made < 10; made += 1) {
      await makeKey(asha.headers, `key ${made}`);
    }
    assert.equal((await call('POST', '/v1/account/keys', asha.headers, { name: 'one too many' })).statusCode, 409);
  });

  it('refuses no key, a malformed key and an unknown key', async () => {
    for (const headers of [{}, { authorization: 'Bearer nope' }, { 'x-api-key': 'hvs_unknown' }]) {
      const refused = await call('GET', '/v1/search?q=x', headers);
      assert.equal(refused.statusCode, 401);
      assert.equal((refused.json() as { error: { code: string } }).error.code, 'invalid_api_key');
    }
    assert.equal(harness.searxng.asked.length, 0);
  });
});

describe('POST /v1/search', () => {
  it('searches with a key, in either header, and reports what is left', async () => {
    const { headers } = await signIn('person-5', 'cleo@example.com');
    const key = await makeKey(headers);
    const response = await call('GET', '/v1/search?q=rust%20book&count=5&language=hi&time_range=y', { authorization: `Bearer ${key}` });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as { query: string; results: Array<{ url: string; score: number; raw_content?: string }>; usage: { credits: number; remaining: number } };
    assert.equal(body.query, 'rust book');
    assert.deepEqual(body.results.map((result) => result.url), ['https://www.rust-lang.org/', 'https://doc.rust-lang.org/book/']);
    assert.deepEqual(body.results.map((result) => result.score), [1, 0.5]);
    assert.ok(body.results.every((result) => result.raw_content === undefined));
    assert.deepEqual(body.usage, { credits: 1, remaining: 999 });
    assert.equal(response.headers['x-credits-remaining'], '999');
    assert.equal(response.headers['cache-control'], 'no-store');
    const asked = harness.searxng.asked[0];
    assert.equal(asked?.searchParams.get('q'), 'rust book');
    assert.equal(asked?.searchParams.get('language'), 'hi');
    assert.equal(asked?.searchParams.get('time_range'), 'year');

    assert.equal((await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'rust' })).statusCode, 200);
  });

  it('turns domain filters into site operators and filters the results too', async () => {
    const { headers } = await signIn('person-6', 'dev@example.com');
    const key = await makeKey(headers);
    const response = await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'rust', include_domains: ['rust-lang.org'], exclude_domains: 'doc.rust-lang.org' });
    assert.equal(response.statusCode, 200);
    assert.equal(harness.searxng.asked[0]?.searchParams.get('q'), 'rust (site:rust-lang.org) -site:doc.rust-lang.org');
    assert.deepEqual((response.json() as { results: Array<{ url: string }> }).results.map((result) => result.url), ['https://www.rust-lang.org/']);
  });

  it('reads the top pages for an advanced search, for 2 credits', async () => {
    const { headers } = await signIn('person-7', 'eve@example.com');
    const key = await makeKey(headers);
    const response = await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'rust', search_depth: 'advanced' });
    const body = response.json() as { results: Array<{ raw_content: string | null }>; usage: { credits: number } };
    assert.equal(body.usage.credits, 2);
    assert.equal(body.results[0]?.raw_content, 'Text of https://www.rust-lang.org/');
  });

  it('refuses a bad request without charging it', async () => {
    const { headers } = await signIn('person-8', 'finn@example.com');
    const key = await makeKey(headers);
    for (const payload of [{}, { query: '' }, { query: 'x', max_results: 50 }, { query: 'x', topic: 'sports' }, { query: 'x', include_domains: ['not a domain'] }]) {
      const refused = await call('POST', '/v1/search', { 'x-api-key': key }, payload);
      assert.equal(refused.statusCode, 400, JSON.stringify(payload));
      assert.equal((refused.json() as { error: { code: string } }).error.code, 'invalid_request');
    }
    const usage = (await call('GET', '/v1/usage', { 'x-api-key': key })).json() as { allowance: { usedToday: number } };
    assert.equal(usage.allowance.usedToday, 0);
  });

  it('gives the credits back when SearXNG fails', async () => {
    const { headers } = await signIn('person-9', 'gia@example.com');
    const key = await makeKey(headers);
    harness.searxng.failing = true;
    const failed = await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'x' });
    assert.equal(failed.statusCode, 502);
    assert.equal((failed.json() as { error: { code: string } }).error.code, 'search_failed');
    const usage = (await call('GET', '/v1/usage', { 'x-api-key': key })).json() as { allowance: { usedToday: number } };
    assert.equal(usage.allowance.usedToday, 0);
  });
});

describe('credits', () => {
  it('stops a day at the daily allowance, before the search runs', async () => {
    const { headers } = await signIn('person-10', 'hal@example.com');
    const key = await makeKey(headers);
    await spendToday('hal@example.com', 999);

    const advanced = await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'a', include_raw_content: true });
    assert.equal(advanced.statusCode, 429);
    assert.equal((advanced.json() as { error: { code: string } }).error.code, 'credit_limit');
    assert.ok(Number(advanced.headers['retry-after']) > 0);
    assert.equal(harness.searxng.asked.length, 0);

    assert.equal((await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'b' })).statusCode, 200);
    assert.equal((await call('POST', '/v1/account/search', headers, { query: 'c' })).statusCode, 429);
  });

  it('gives an unlimited email no limits, and only that exact address', async () => {
    const { headers, account } = await signIn('owner', 'Owner@Example.com');
    assert.equal((account.json() as { user: { unlimited: boolean } }).user.unlimited, true);
    await spendToday('owner@example.com', 50_000);
    const searched = await call('POST', '/v1/account/search', headers, { query: 'still going' });
    assert.equal(searched.statusCode, 200);
    assert.equal((searched.json() as { usage: { remaining: number | null } }).usage.remaining, null);
    assert.equal(searched.headers['x-credits-remaining'], undefined);

    for (const lookalike of ['owner@example.co', 'owner+1@example.com', 'owner@example.com.evil.test']) {
      const other = await signIn(`other-${lookalike}`, lookalike, '198.51.100.7');
      assert.equal((other.account.json() as { user: { unlimited: boolean } }).user.unlimited, false, lookalike);
    }
  });

  it('holds a month to the monthly allowance', async () => {
    const { Accounts } = await import('../src/accounts/accounts.js');
    const ledger = new Accounts(harness.database, { daily: 1_000, monthly: 30_000, unlimitedEmails: [], keysPerAccount: 10, newAccountsPerAddressPerDay: 3 }, 'test-secret-of-sixteen-chars');
    const account = await ledger.signedIn({ subject: 'monthly', email: 'ida@example.com' }, '203.0.113.20', new Date('2026-12-01T10:00:00Z'));
    for (let day = 1; day <= 30; day += 1) {
      await ledger.spend(account.id, 1_000, new Date(Date.UTC(2026, 11, day, 10)));
    }
    await assert.rejects(ledger.spend(account.id, 1, new Date('2026-12-31T10:00:00Z')), /month/);
    assert.equal((await ledger.spend(account.id, 1, new Date('2027-01-01T10:00:00Z'))).remaining, 999);
  });

  it('cannot be overspent by requests arriving together', async () => {
    const { headers } = await signIn('person-11', 'jo@example.com');
    const key = await makeKey(headers);
    await spendToday('jo@example.com', 995);
    const answers = await Promise.all(Array.from({ length: 12 }, () => call('POST', '/v1/search', { 'x-api-key': key }, { query: 'x' })));
    assert.equal(answers.filter((answer) => answer.statusCode === 200).length, 5);
    assert.equal(answers.filter((answer) => answer.statusCode === 429).length, 7);
  });
});

describe('POST /v1/extract', () => {
  it('reads public pages and refuses internal addresses, 1 credit per 5', async () => {
    const { headers } = await signIn('person-12', 'kai@example.com');
    const key = await makeKey(headers);
    const extracted = await call('POST', '/v1/extract', { 'x-api-key': key }, {
      urls: ['https://example.com/a', 'http://169.254.169.254/latest/meta-data/', 'http://localhost/admin'],
    });
    assert.equal(extracted.statusCode, 200);
    const body = extracted.json() as { results: Array<{ url: string }>; failed_results: Array<{ url: string }>; usage: { credits: number } };
    assert.deepEqual(body.results.map((page) => page.url), ['https://example.com/a']);
    assert.equal(body.failed_results.length, 2);
    assert.equal(body.usage.credits, 1);
    assert.deepEqual(harness.read, ['https://example.com/a']);
    const tooMany = await call('POST', '/v1/extract', { 'x-api-key': key }, { urls: Array.from({ length: 11 }, (_, n) => `https://e.test/${n}`) });
    assert.equal(tooMany.statusCode, 400);
  });
});

describe('administrators', () => {
  it('lists accounts and suspends one, which stops its keys at once', async () => {
    const person = await signIn('person-13', 'lee@example.com');
    const key = await makeKey(person.headers);
    const admin = await signIn('admin', 'admin@example.com');
    assert.equal((admin.account.json() as { user: { admin: boolean } }).user.admin, true);

    assert.equal((await call('GET', '/v1/admin/accounts', person.headers)).statusCode, 403);
    const listed = (await call('GET', '/v1/admin/accounts', admin.headers)).json() as { accounts: Array<{ id: string; email: string }> };
    const id = listed.accounts.find((entry) => entry.email === 'lee@example.com')?.id ?? '';

    await call('POST', `/v1/admin/accounts/${id}/suspend`, admin.headers, { reason: 'scraping' });
    assert.equal((await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'x' })).statusCode, 403);
    assert.equal((await call('GET', '/v1/account', person.headers)).statusCode, 403);

    await call('POST', `/v1/admin/accounts/${id}/suspend`, admin.headers, { reason: null });
    assert.equal((await call('POST', '/v1/search', { 'x-api-key': key }, { query: 'x' })).statusCode, 200);
  });
});

describe('abuse limits', () => {
  it('holds one key to its requests per minute, in the API’s error shape', async () => {
    const { headers } = await signIn('person-14', 'max@example.com');
    const key = await makeKey(headers);
    let last = await call('GET', '/v1/usage', { 'x-api-key': key }, undefined, '198.18.0.1');
    for (let sent = 1; sent < 61; sent += 1) {
      last = await call('GET', '/v1/usage', { 'x-api-key': key }, undefined, `198.18.0.${(sent % 250) + 1}`);
    }
    assert.equal(last.statusCode, 429);
    assert.equal((last.json() as { error: { code: string } }).error.code, 'rate_limited');
  });

  it('refuses an address that keeps sending made-up keys, even with a real one', async () => {
    const { headers } = await signIn('person-15', 'ned@example.com');
    const key = await makeKey(headers);
    for (let tried = 0; tried < 20; tried += 1) {
      assert.equal((await call('GET', '/v1/usage', { 'x-api-key': `hvs_made_up_${tried}` }, undefined, '198.51.100.99')).statusCode, 401);
    }
    const blocked = await call('GET', '/v1/usage', { 'x-api-key': key }, undefined, '198.51.100.99');
    assert.equal(blocked.statusCode, 429);
    assert.equal((await call('GET', '/v1/usage', { 'x-api-key': key }, undefined, '198.51.100.100')).statusCode, 200);
  });
});

describe('health and meta', () => {
  it('tells the console the limits without a sign-in', async () => {
    const meta = await call('GET', '/v1/meta');
    assert.deepEqual(meta.json(), { signIn: true, allowance: { daily: 1000, monthly: 30000 }, keysPerAccount: 10, requestsPerMinute: 60, contact: null });
  });

  it('answers', async () => {
    const health = await call('GET', '/health');
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { status: 'ok', database: true, signIn: true });
  });
});
