import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { WrongKeyGuard } from '../src/accounts/api-keys.js';
import { Configuration } from '../src/config.js';
import { SearchService, searchRequestSchema } from '../src/search/search-service.js';

const base = { DATABASE_URL: 'postgresql://u:p@localhost/db', ADDRESS_HASH_SECRET: 'x'.repeat(16) };

describe('Configuration', () => {
  it('has the documented defaults', () => {
    const configuration = Configuration.from(base);
    assert.deepEqual(configuration.allowance, { daily: 1_000, monthly: 30_000, unlimitedEmails: [], keysPerAccount: 10, newAccountsPerAddressPerDay: 3 });
    assert.equal(configuration.signIn, null);
  });

  it('reads lists in lower case and derives the key set address', () => {
    const configuration = Configuration.from({ ...base, UNLIMITED_EMAILS: ' Me@Example.com, you@example.com ', OIDC_ISSUER: 'https://cognito-idp.ap-south-1.amazonaws.com/pool/', OIDC_AUDIENCE: 'client' });
    assert.deepEqual(configuration.allowance.unlimitedEmails, ['me@example.com', 'you@example.com']);
    assert.deepEqual(configuration.signIn, {
      issuer: 'https://cognito-idp.ap-south-1.amazonaws.com/pool',
      audience: 'client',
      jwksUrl: 'https://cognito-idp.ap-south-1.amazonaws.com/pool/.well-known/jwks.json',
    });
  });

  it('treats empty values as unset, as Docker Compose passes them', () => {
    const configuration = Configuration.from({ ...base, OIDC_ISSUER: '', OIDC_AUDIENCE: '', DAILY_CREDITS: '' });
    assert.equal(configuration.signIn, null);
    assert.equal(configuration.allowance.daily, 1_000);
  });

  it('refuses a short address secret and half a provider', () => {
    assert.throws(() => Configuration.from({ ...base, ADDRESS_HASH_SECRET: 'short' }), /ADDRESS_HASH_SECRET/);
    assert.throws(() => Configuration.from({ ...base, OIDC_ISSUER: 'https://issuer.test' }), /OIDC_ISSUER/);
  });
});

describe('credits per request', () => {
  it('costs 1 for a basic search, 2 when pages are read, 1 per 5 addresses to extract', () => {
    assert.equal(SearchService.creditsFor(searchRequestSchema.parse({ query: 'x' })), 1);
    assert.equal(SearchService.creditsFor(searchRequestSchema.parse({ query: 'x', search_depth: 'advanced' })), 2);
    assert.equal(SearchService.creditsFor(searchRequestSchema.parse({ query: 'x', include_raw_content: 'true' })), 2);
    assert.deepEqual([1, 5, 6, 10].map((count) => SearchService.creditsForExtract(count)), [1, 1, 2, 2]);
  });
});

describe('WrongKeyGuard', () => {
  it('blocks an address after too many wrong keys, until the window passes', () => {
    const guard = new WrongKeyGuard(3, 1_000, 100);
    for (let tried = 0; tried < 3; tried += 1) {
      guard.check('a', 0);
      guard.failed('a', 0);
    }
    assert.throws(() => guard.check('a', 10));
    guard.check('b', 10);
    guard.check('a', 1_001);
  });

  it('forgets the oldest address when full', () => {
    const guard = new WrongKeyGuard(1, 1_000, 2);
    guard.failed('a', 0);
    guard.failed('b', 0);
    guard.failed('c', 0);
    guard.check('a', 1);
    assert.throws(() => guard.check('c', 1));
  });
});
