import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { SearchUnavailable, SearxngClient, type SearxngOptions } from '../src/search/searxng.js';

const options: SearxngOptions = { count: 10, language: 'en', safesearch: 1, page: 1, timeRange: null, categories: null };

describe('SearxngClient', () => {
  it('asks again when every engine failed, then says so instead of returning nothing', async () => {
    let calls = 0;
    const down = new SearxngClient('http://searxng.test', (async () => {
      calls += 1;
      return Response.json({ results: [], unresponsive_engines: [['duckduckgo', 'CAPTCHA']] });
    }) as typeof fetch);
    await assert.rejects(down.search('rust', options), SearchUnavailable);
    assert.equal(calls, 2);
  });

  it('recovers when the second try finds results', async () => {
    let calls = 0;
    const flaky = new SearxngClient('http://searxng.test', (async () => {
      calls += 1;
      return calls === 1
        ? Response.json({ results: [], unresponsive_engines: [['brave', 'timeout']] })
        : Response.json({ results: [{ title: 'Rust', url: 'https://www.rust-lang.org/', content: 'A language' }] });
    }) as typeof fetch);
    assert.equal((await flaky.search('rust', options)).length, 1);
  });

  it('returns an honest empty list when the engines answered and found nothing', async () => {
    const quiet = new SearxngClient('http://searxng.test', (async () => Response.json({ results: [] })) as typeof fetch);
    assert.deepEqual(await quiet.search('qwxzv', options), []);
  });
});
