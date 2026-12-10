import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Admin, ApiProblem, Console, type Account, type AccountListing, type ApiKey, type ExtractAnswer, type SearchAnswer, type SearchOptions } from '../api.js';
import { Code, CopyButton, Format, Notice, Problem } from '../components.js';
import { Samples } from '../samples.js';
import type { Person } from '../session.js';
import { useMeta } from '../site.js';
import { DocsBody } from './Docs.js';

export type ConsoleTab = 'overview' | 'keys' | 'playground' | 'docs' | 'admin';

const tabLabels: Record<ConsoleTab, string> = {
  overview: 'Usage',
  keys: 'API keys',
  playground: 'Playground',
  docs: 'Docs',
  admin: 'Admin',
};

/// The signed-in console: usage against the allowance, the person's keys, a playground and the docs.
export function ConsolePage({ tab, person }: { tab: ConsoleTab; person: Person }): JSX.Element {
  const [account, setAccount] = useState<Account | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const reload = useCallback(() => {
    Console.account()
      .then((loaded) => {
        setAccount(loaded);
        setProblem(null);
      })
      .catch((cause: unknown) => setProblem(cause instanceof Error ? cause.message : 'The console could not load.'));
  }, []);

  useEffect(() => {
    reload();
  }, [reload, tab]);

  return (
    <div className="console">
      <aside className="console__side">
        <div className="console__who" title={person.email}>
          <span className="tiny muted">Signed in as</span>
          <span className="strong ellipsis">{person.email}</span>
          {account?.user.unlimited === true && <span className="badge badge--ok">Unlimited</span>}
        </div>
        <nav aria-label="Console">
          {(Object.keys(tabLabels) as ConsoleTab[]).filter((entry) => entry !== 'admin' || account?.user.admin === true).map((entry) => (
            <a key={entry} href={`#/console/${entry}`} className={entry === tab ? 'is-current' : ''}>
              {tabLabels[entry]}
            </a>
          ))}
        </nav>
        {account !== null && <Meter account={account} />}
      </aside>
      <section className="console__main">
        <Problem message={problem} />
        {account === null && problem === null && <div className="loading">Loading your account…</div>}
        {account !== null && tab === 'overview' && <Overview account={account} />}
        {account !== null && tab === 'keys' && <Keys account={account} onChanged={reload} />}
        {account !== null && tab === 'playground' && <Playground onUsed={reload} />}
        {tab === 'docs' && <DocsBody />}
        {account !== null && tab === 'admin' && (account.user.admin ? <AdminPanel /> : <Problem message="This needs an administrator." />)}
      </section>
    </div>
  );
}

function Meter({ account }: { account: Account }): JSX.Element {
  const { allowance } = account;
  if (allowance.unlimited) {
    return (
      <div className="meter">
        <div className="tiny muted">Credits</div>
        <div className="strong">Unlimited</div>
        <div className="tiny muted">{Format.count(allowance.usedToday)} used today</div>
      </div>
    );
  }
  const daily = allowance.daily ?? 1;
  const monthly = allowance.monthly ?? 1;
  return (
    <div className="meter">
      <Bar label="Today" used={allowance.usedToday} of={daily} />
      <Bar label="This month" used={allowance.usedThisMonth} of={monthly} />
    </div>
  );
}

function Bar({ label, used, of }: { label: string; used: number; of: number }): JSX.Element {
  const share = Math.min(1, used / of);
  return (
    <div className="bar">
      <div className="bar__label">
        <span>{label}</span>
        <span>
          {Format.count(used)} / {Format.count(of)}
        </span>
      </div>
      <div className="bar__track" role="progressbar" aria-label={`${label}: ${used} of ${of} credits used`} aria-valuemin={0} aria-valuemax={of} aria-valuenow={used}>
        <div className={`bar__fill${share >= 0.9 ? ' bar__fill--high' : ''}`} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

function Overview({ account }: { account: Account }): JSX.Element {
  const { allowance } = account;
  const meta = useMeta();
  const live = account.keys.filter((key) => key.revokedAt === null);
  return (
    <>
      <h1>Usage</h1>
      <div className="tiles">
        <Tile label="Credits left today" value={allowance.remaining === null ? 'Unlimited' : Format.count(allowance.remaining)} />
        <Tile label="Used today" value={allowance.unlimited ? Format.count(allowance.usedToday) : `${Format.count(allowance.usedToday)} of ${Format.count(allowance.daily ?? 0)}`} />
        <Tile label="Used this month" value={allowance.unlimited ? Format.count(allowance.usedThisMonth) : `${Format.count(allowance.usedThisMonth)} of ${Format.count(allowance.monthly ?? 0)}`} />
        <Tile label="Active keys" value={`${live.length} of ${meta.keysPerAccount}`} />
      </div>
      <History days={account.history} />
      {live.length === 0 && (
        <Notice tone="warn">
          You have no API key yet. <a href="#/console/keys">Make one</a> to call the API from your programs, or try a search in the{' '}
          <a href="#/console/playground">playground</a>.
        </Notice>
      )}
      <h2>Quick start</h2>
      <p className="muted">Keep the key on a server or in an environment variable, never in a web page or a public repository.</p>
      <Code samples={Samples.search()} />
    </>
  );
}

function Tile({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="tile">
      <div className="tile__label">{label}</div>
      <div className="tile__value">{value}</div>
    </div>
  );
}

/// Credits used each day for the last 30 days.
function History({ days }: { days: Account['history'] }): JSX.Element {
  const byDay = new Map(days.map((entry) => [entry.day, entry]));
  const today = new Date();
  const span = Array.from({ length: 30 }, (_, index) => {
    const moment = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (29 - index)));
    const day = moment.toISOString().slice(0, 10);
    return { day, credits: byDay.get(day)?.credits ?? 0, requests: byDay.get(day)?.requests ?? 0 };
  });
  const top = Math.max(...span.map((entry) => entry.credits), 1);
  const total = span.reduce((sum, entry) => sum + entry.credits, 0);
  return (
    <div className="panel">
      <div className="panel__head">
        <h2>Last 30 days</h2>
        <span className="muted tiny">{Format.count(total)} credits</span>
      </div>
      <div className="chart" role="img" aria-label={`Credits used per day over the last 30 days, ${total} in all`}>
        {span.map((entry) => (
          <div key={entry.day} className="chart__col" title={`${entry.day}: ${entry.credits} credits, ${entry.requests} requests`}>
            <div className="chart__bar" style={{ height: `${(entry.credits / top) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="chart__axis tiny muted">
        <span>{Format.date(span[0]?.day ?? '')}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

function Keys({ account, onChanged }: { account: Account; onChanged: () => void }): JSX.Element {
  const meta = useMeta();
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const act = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onChanged();
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      const result = await Console.createKey(name.trim());
      setMade({ key: result.key, name: result.summary.name });
      setName('');
    });
  };

  const live = account.keys.filter((key) => key.revokedAt === null);
  const revoked = account.keys.filter((key) => key.revokedAt !== null);

  return (
    <>
      <h1>API keys</h1>
      <p className="muted">
        Every key draws on your one allowance. Make one per project, so you can revoke one without stopping the others. Up to{' '}
        {meta.keysPerAccount} at once.
      </p>

      <form className="panel row" onSubmit={create}>
        <input
          className="input grow"
          placeholder="What it is for, e.g. Research agent"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          aria-label="Key name"
        />
        <button type="submit" className="btn btn--primary" disabled={busy || name.trim().length === 0 || live.length >= meta.keysPerAccount}>
          Create key
        </button>
      </form>

      {made !== null && (
        <Notice tone="ok">
          <div className="strong">Your key for “{made.name}”. Copy it now: we only keep a hash, so it cannot be shown again.</div>
          <div className="keyline">
            <code>{made.key}</code>
            <CopyButton text={made.key} />
            <button type="button" className="btn btn--ghost btn--small" onClick={() => setMade(null)}>
              Done
            </button>
          </div>
          <div className="tiny">
            Use it as <code>Authorization: Bearer {made.key.slice(0, 8)}…</code> or <code>X-API-Key</code>.
          </div>
        </Notice>
      )}
      <Problem message={problem} />

      <div className="tablewrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Key</th>
              <th>Requests</th>
              <th>Last used</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {live.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">No keys yet.</td>
              </tr>
            )}
            {live.map((key) => (
              <KeyRow key={key.id} entry={key} busy={busy} act={act} />
            ))}
          </tbody>
        </table>
      </div>
      {revoked.length > 0 && (
        <details className="revoked">
          <summary className="muted">{revoked.length} revoked</summary>
          <ul>
            {revoked.map((key) => (
              <li key={key.id} className="tiny muted">
                {key.name} · <code>{key.prefix}…</code> · revoked {Format.date(key.revokedAt ?? key.createdAt)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function KeyRow({ entry, busy, act }: { entry: ApiKey; busy: boolean; act: (work: () => Promise<void>) => Promise<void> }): JSX.Element {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(entry.name);
  return (
    <tr>
      <td className="strong">
        {renaming ? (
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                await Console.renameKey(entry.id, name.trim());
                setRenaming(false);
              });
            }}
          >
            <input className="input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} aria-label="New name" />
            <button type="submit" className="btn btn--small" disabled={busy || name.trim().length === 0}>Save</button>
          </form>
        ) : (
          entry.name
        )}
      </td>
      <td><code>{entry.prefix}…</code></td>
      <td>{Format.count(entry.totalRequests)}</td>
      <td>{entry.lastUsedAt === null ? 'Never' : Format.ago(entry.lastUsedAt)}</td>
      <td>{Format.date(entry.createdAt)}</td>
      <td className="actions">
        <button type="button" className="btn btn--ghost btn--small" disabled={busy} onClick={() => setRenaming((now) => !now)}>
          {renaming ? 'Cancel' : 'Rename'}
        </button>
        <button
          type="button"
          className="btn btn--danger btn--small"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Revoke “${entry.name}”? Anything using it stops working at once.`)) {
              void act(async () => {
                await Console.revokeKey(entry.id);
              });
            }
          }}
        >
          Revoke
        </button>
      </td>
    </tr>
  );
}

const splitDomains = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
    .filter((entry) => entry.length > 0);

/// Searches and page reading from the browser, paid from the allowance, signed in rather than
/// with a key, so trying the API never means pasting a key into a web page.
function Playground({ onUsed }: { onUsed: () => void }): JSX.Element {
  const [mode, setMode] = useState<'search' | 'extract'>('search');
  const [options, setOptions] = useState<SearchOptions>({
    query: '',
    search_depth: 'basic',
    topic: 'general',
    max_results: 5,
    include_domains: [],
    exclude_domains: [],
    include_images: false,
    language: 'all',
    safe_search: 1,
  });
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [urls, setUrls] = useState('');
  const [answer, setAnswer] = useState<SearchAnswer | null>(null);
  const [extracted, setExtracted] = useState<ExtractAnswer | null>(null);
  const [view, setView] = useState<'results' | 'json'>('results');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const set = <K extends keyof SearchOptions>(key: K, value: SearchOptions[K]) => setOptions((now) => ({ ...now, [key]: value }));

  const run = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const work =
      mode === 'search'
        ? Console.search({ ...options, query: options.query.trim(), include_domains: splitDomains(include), exclude_domains: splitDomains(exclude) }).then(
            (result) => {
              setAnswer(result);
              setExtracted(null);
            },
          )
        : Console.extract(urls.split(/\s+/).map((entry) => entry.trim()).filter((entry) => entry.length > 0)).then((result) => {
            setExtracted(result);
            setAnswer(null);
          });
    work
      .then(onUsed)
      .catch((cause: unknown) => {
        setProblem(cause instanceof ApiProblem || cause instanceof Error ? cause.message : 'The request failed.');
      })
      .finally(() => setBusy(false));
  };

  const urlCount = urls.split(/\s+/).filter((entry) => entry.trim().length > 0).length;
  const cost = mode === 'search' ? (options.search_depth === 'advanced' ? 2 : 1) : Math.max(1, Math.ceil(urlCount / 5));
  const ready = mode === 'search' ? options.query.trim().length > 0 : urlCount > 0 && urlCount <= 10;

  return (
    <>
      <h1>Playground</h1>
      <div className="segmented" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'search'} className={mode === 'search' ? 'is-current' : ''} onClick={() => setMode('search')}>
          Search
        </button>
        <button type="button" role="tab" aria-selected={mode === 'extract'} className={mode === 'extract' ? 'is-current' : ''} onClick={() => setMode('extract')}>
          Extract
        </button>
      </div>

      <form className="panel playground" onSubmit={run}>
        {mode === 'search' ? (
          <>
            <input
              className="input input--big"
              placeholder="Search the web…"
              value={options.query}
              maxLength={400}
              onChange={(event) => set('query', event.target.value)}
              aria-label="Query"
            />
            <div className="options">
              <label className="field">
                <span>Depth</span>
                <select className="input" value={options.search_depth} onChange={(event) => set('search_depth', event.target.value as SearchOptions['search_depth'])}>
                  <option value="basic">Basic: extracts (1 credit)</option>
                  <option value="advanced">Advanced: read pages (2 credits)</option>
                </select>
              </label>
              <label className="field">
                <span>Topic</span>
                <select className="input" value={options.topic} onChange={(event) => set('topic', event.target.value as SearchOptions['topic'])}>
                  <option value="general">General</option>
                  <option value="news">News</option>
                </select>
              </label>
              <label className="field">
                <span>Time range</span>
                <select
                  className="input"
                  value={options.time_range ?? ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    setOptions((now) => {
                      const { time_range: _dropped, ...rest } = now;
                      return value === '' ? rest : { ...rest, time_range: value as NonNullable<SearchOptions['time_range']> };
                    });
                  }}
                >
                  <option value="">Any time</option>
                  <option value="day">Past day</option>
                  <option value="week">Past week</option>
                  <option value="month">Past month</option>
                  <option value="year">Past year</option>
                </select>
              </label>
              <label className="field">
                <span>Results</span>
                <input className="input" type="number" min={1} max={20} value={options.max_results} onChange={(event) => set('max_results', Math.min(20, Math.max(1, Number(event.target.value) || 1)))} />
              </label>
              <label className="field">
                <span>Language</span>
                <select className="input" value={options.language} onChange={(event) => set('language', event.target.value)}>
                  <option value="all">Any</option>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="bn">Bengali</option>
                  <option value="ta">Tamil</option>
                  <option value="te">Telugu</option>
                  <option value="mr">Marathi</option>
                  <option value="gu">Gujarati</option>
                  <option value="kn">Kannada</option>
                  <option value="ml">Malayalam</option>
                  <option value="pa">Punjabi</option>
                  <option value="ur">Urdu</option>
                </select>
              </label>
              <label className="field">
                <span>Safe search</span>
                <select className="input" value={options.safe_search} onChange={(event) => set('safe_search', Number(event.target.value) as 0 | 1 | 2)}>
                  <option value={0}>Off</option>
                  <option value={1}>Moderate</option>
                  <option value={2}>Strict</option>
                </select>
              </label>
              <label className="field field--wide">
                <span>Only these sites</span>
                <input className="input" placeholder="e.g. gov.in, wikipedia.org" value={include} onChange={(event) => setInclude(event.target.value)} />
              </label>
              <label className="field field--wide">
                <span>Leave out these sites</span>
                <input className="input" placeholder="e.g. pinterest.com" value={exclude} onChange={(event) => setExclude(event.target.value)} />
              </label>
              <label className="check">
                <input type="checkbox" checked={options.include_images} onChange={(event) => set('include_images', event.target.checked)} />
                <span>Include images</span>
              </label>
            </div>
          </>
        ) : (
          <label className="field">
            <span>Addresses to read, one per line (up to 10)</span>
            <textarea className="input" rows={5} placeholder="https://example.com/article" value={urls} onChange={(event) => setUrls(event.target.value)} />
          </label>
        )}
        <div className="row row--end">
          <span className="tiny muted">Costs {cost} credit{cost === 1 ? '' : 's'}</span>
          <button type="submit" className="btn btn--primary" disabled={busy || !ready}>
            {busy ? (mode === 'search' ? 'Searching…' : 'Reading…') : mode === 'search' ? 'Search' : 'Extract'}
          </button>
        </div>
      </form>

      <Problem message={problem} />

      {(answer !== null || extracted !== null) && (
        <div className="segmented segmented--small">
          <button type="button" className={view === 'results' ? 'is-current' : ''} onClick={() => setView('results')}>Results</button>
          <button type="button" className={view === 'json' ? 'is-current' : ''} onClick={() => setView('json')}>JSON</button>
        </div>
      )}
      {view === 'json' && (answer !== null || extracted !== null) && (
        <pre className="answer answer--tall"><code>{JSON.stringify(answer ?? extracted, null, 2)}</code></pre>
      )}
      {view === 'results' && answer !== null && <SearchResults answer={answer} />}
      {view === 'results' && extracted !== null && <ExtractResults answer={extracted} />}
    </>
  );
}

function SearchResults({ answer }: { answer: SearchAnswer }): JSX.Element {
  return (
    <div className="results">
      <div className="tiny muted">
        {answer.results.length} results in {answer.response_time}s · {answer.usage.credits} credit{answer.usage.credits === 1 ? '' : 's'}
        {answer.usage.remaining === null ? '' : ` · ${Format.count(answer.usage.remaining)} left`}
      </div>
      {answer.images.length > 0 && (
        <div className="images">
          {answer.images.map((image) => (
            <a key={image.url} href={image.source} target="_blank" rel="noreferrer noopener" title={image.description}>
              {image.description}
            </a>
          ))}
        </div>
      )}
      {answer.results.length === 0 && <p className="muted">Nothing found. Try other words, or a wider time range.</p>}
      {answer.results.map((result) => (
        <article key={result.url} className="result">
          <div className="result__head">
            <a href={result.url} target="_blank" rel="noreferrer noopener" className="strong">{result.title || result.url}</a>
            <span className="score" title="Relevance, 0 to 1">{result.score.toFixed(2)}</span>
          </div>
          <div className="tiny muted ellipsis">{result.url}</div>
          {result.content.length > 0 && <p>{result.content}</p>}
          <div className="tiny muted">
            {result.published_date !== null && <>{result.published_date.slice(0, 10)} · </>}
            {result.engines.join(', ')}
          </div>
          {result.raw_content !== undefined && (
            <details>
              <summary className="tiny">{result.raw_content === null ? 'Page could not be read' : `Page text (${Format.count(result.raw_content.length)} characters)`}</summary>
              {result.raw_content !== null && <pre className="pagetext">{result.raw_content}</pre>}
            </details>
          )}
        </article>
      ))}
    </div>
  );
}

function ExtractResults({ answer }: { answer: ExtractAnswer }): JSX.Element {
  return (
    <div className="results">
      <div className="tiny muted">
        {answer.results.length} read, {answer.failed_results.length} failed, in {answer.response_time}s
      </div>
      {answer.failed_results.map((failure) => (
        <Notice key={failure.url} tone="warn">
          <span className="strong">{failure.url}</span>: {failure.error}
        </Notice>
      ))}
      {answer.results.map((page) => (
        <article key={page.url} className="result">
          <a href={page.url} target="_blank" rel="noreferrer noopener" className="strong">{page.title || page.url}</a>
          <div className="tiny muted ellipsis">{page.url}</div>
          <pre className="pagetext">{page.raw_content}</pre>
        </article>
      ))}
    </div>
  );
}

/// For administrators (ADMIN_EMAILS on the server): every account, its use this month, and
/// suspend or restore. Suspending stops the account's keys at once.
function AdminPanel(): JSX.Element {
  const [accounts, setAccounts] = useState<AccountListing[] | null>(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    Admin.accounts()
      .then((loaded) => setAccounts(loaded.accounts))
      .catch((cause: unknown) => setProblem(cause instanceof Error ? cause.message : 'The accounts could not load.'));
  }, []);

  const change = (entry: AccountListing, reason: string | null) => {
    setBusy(true);
    setProblem(null);
    Admin.suspend(entry.id, reason)
      .then((loaded) => setAccounts(loaded.accounts))
      .catch((cause: unknown) => setProblem(cause instanceof Error ? cause.message : 'That did not work.'))
      .finally(() => setBusy(false));
  };

  const shown = (accounts ?? []).filter((entry) => entry.email.includes(filter.trim().toLowerCase()));
  return (
    <>
      <h1>Accounts</h1>
      <div className="panel row">
        <input className="input grow" placeholder="Filter by email" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter by email" />
        <span className="tiny muted">{accounts === null ? '' : `${shown.length} of ${accounts.length}`}</span>
      </div>
      <Problem message={problem} />
      {accounts === null && problem === null && <div className="loading">Loading accounts…</div>}
      {accounts !== null && (
        <div className="tablewrap">
          <table className="table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Credits this month</th>
                <th>Keys</th>
                <th>Last seen</th>
                <th>Joined</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((entry) => (
                <tr key={entry.id}>
                  <td className="strong">
                    {entry.email} {entry.unlimited && <span className="badge badge--ok">Unlimited</span>}
                    {entry.suspendedAt !== null && <div className="tiny muted">Suspended: {entry.suspendedReason ?? 'no reason given'}</div>}
                  </td>
                  <td>{Format.count(entry.usedThisMonth)}</td>
                  <td>{Format.count(entry.activeKeys)}</td>
                  <td>{Format.ago(entry.lastSeenAt)}</td>
                  <td>{Format.date(entry.createdAt)}</td>
                  <td className="actions">
                    {entry.suspendedAt === null ? (
                      <button
                        type="button"
                        className="btn btn--danger btn--small"
                        disabled={busy}
                        onClick={() => {
                          const reason = window.prompt(`Suspend ${entry.email}? Their keys stop working at once. Reason:`);
                          if (reason !== null && reason.trim().length > 0) {
                            change(entry, reason.trim());
                          }
                        }}
                      >
                        Suspend
                      </button>
                    ) : (
                      <button type="button" className="btn btn--small" disabled={busy} onClick={() => change(entry, null)}>
                        Restore
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
