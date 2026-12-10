import { Code } from '../components.js';
import { Samples } from '../samples.js';
import { signInConfigured } from '../session.js';
import { Site, useMeta } from '../site.js';

/// What the search API is, how it works, what it costs, and the way in.
export function HomePage({ signedIn }: { signedIn: boolean }): JSX.Element {
  const meta = useMeta();
  const { daily, monthly } = meta.allowance;
  const start = signedIn ? '#/console/keys' : '#/register';
  return (
    <>
      <section className="hero">
        <div className="hero__text">
          <p className="eyebrow">Web search API for AI models and agents</p>
          <h1>Give your LLM the live web, with one API key.</h1>
          <p className="lead">
            {Site.name} finds pages across the open web, ranks them, and hands them back as clean,
            structured JSON your model can read: titles, links, extracts, relevance scores, and the full text of
            each page when you ask for it.
          </p>
          <div className="hero__actions">
            {signInConfigured ? (
              <>
                <a className="btn btn--primary" href={start}>{signedIn ? 'Make an API key' : 'Register free'}</a>
                <a className="btn btn--ghost" href={signedIn ? '#/console/overview' : '#/signin'}>{signedIn ? 'Open the console' : 'Sign in'}</a>
              </>
            ) : (
              <>
                <a className="btn btn--primary" href="#/docs">Read the API docs</a>
                <a className="btn btn--ghost" href={Site.repository}>View on GitHub</a>
              </>
            )}
          </div>
          <p className="hero__fine">
            {daily} credits a day, {monthly} a month, free. Open source under the MIT licence: <a href={Site.repository}>run your own</a>.
          </p>
        </div>
        <div className="hero__sample">
          <Code samples={Samples.search()} />
          <pre className="answer" aria-label="Example response">
            <code>{`{
  "query": "latest RBI repo rate decision",
  "results": [
    {
      "title": "RBI Monetary Policy Statement …",
      "url": "https://www.rbi.org.in/…",
      "content": "The Monetary Policy Committee …",
      "score": 1,
      "published_date": "2026-12-05"
    }
  ],
  "usage": { "credits": 1, "remaining": 99 }
}`}</code>
          </pre>
        </div>
      </section>

      <section className="band">
        <h2>What it does</h2>
        <div className="grid grid--3">
          <Feature title="Search the web" text="Ask in plain words and get the most relevant pages, scored from 0 to 1, with a short extract of each." />
          <Feature title="Read the pages" text="Set search_depth to advanced and the top pages come back as clean text, without menus, ads or scripts, ready to put in a prompt." />
          <Feature title="Extract any page" text="Give up to ten addresses to /v1/extract and get each one's title and readable text." />
          <Feature title="News and time ranges" text="Keep to news, or to the last day, week, month or year, for questions about what is happening now." />
          <Feature title="Filter by site" text="Keep results to the sites you trust with include_domains, or leave some out with exclude_domains." />
          <Feature title="Every language" text="Search in English, Hindi, Tamil, Bengali and other languages, and get results in that language." />
        </div>
      </section>

      <section className="band band--sunk">
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <span className="steps__n">1</span>
            <div>
              <h3>Your program asks</h3>
              <p>It sends a search to <code>/v1/search</code> with your API key, from a server, an agent or a notebook.</p>
            </div>
          </li>
          <li>
            <span className="steps__n">2</span>
            <div>
              <h3>Many engines answer</h3>
              <p>
                The server runs its own private SearXNG, the open-source metasearch engine, which asks several search engines at
                once, merges what they find and drops duplicates.
              </p>
            </div>
          </li>
          <li>
            <span className="steps__n">3</span>
            <div>
              <h3>Ranked and read</h3>
              <p>Results are scored for relevance. For an advanced search, the top pages are fetched and turned into plain text.</p>
            </div>
          </li>
          <li>
            <span className="steps__n">4</span>
            <div>
              <h3>Your model answers</h3>
              <p>You get JSON back in about a second or two. Pass it to your model as a tool result, and cite the links.</p>
            </div>
          </li>
        </ol>
      </section>

      <section className="band">
        <h2>For agents and LLMs</h2>
        <p className="band__lead">
          Give the search to your model as a tool. The schema works with OpenAI-style function calling, Anthropic tool use, LangChain,
          LlamaIndex and most agent frameworks.
        </p>
        <Code samples={Samples.tool()} />
      </section>

      <section className="band band--sunk">
        <h2>Credits</h2>
        <div className="grid grid--2">
          <div className="card">
            <h3>Free allowance</h3>
            <p className="big">{daily} <span>credits a day</span></p>
            <p className="big">{monthly} <span>credits a month</span></p>
            <p className="muted">
              The day resets at midnight UTC, the month on the 1st. Up to {meta.keysPerAccount} API keys, all drawing on the same
              allowance.
            </p>
          </div>
          <div className="card">
            <h3>What each request costs</h3>
            <table className="table">
              <tbody>
                <tr><td>Basic search</td><td>1 credit</td></tr>
                <tr><td>Advanced search, or with page text</td><td>2 credits</td></tr>
                <tr><td>Extract, per 5 addresses</td><td>1 credit</td></tr>
                <tr><td>A search that fails on our side</td><td>Free, refunded</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="band">
        <h2>Safe by design</h2>
        <div className="grid grid--3">
          <Feature title="Nothing kept" text="We count requests to enforce the allowance. What you search for, and what comes back, is never stored." />
          <Feature title="Keys stored as hashes" text="Each key is shown to you once. We keep only a hash, so a leak of our database does not leak your keys. Revoke one and it stops at once." />
          <Feature title="Open source" text="MIT-licensed. Read exactly what the server does with your requests, or run your own copy with Docker in a few minutes." />
        </div>
      </section>

      <section className="cta">
        <h2>Start in a minute</h2>
        {signInConfigured ? (
          <>
            <p>Register with your email, confirm the code we send, and make your first key.</p>
            <a className="btn btn--primary" href={start}>{signedIn ? 'Make an API key' : 'Register free'}</a>
          </>
        ) : (
          <>
            <p>Ask this server&apos;s operator for a key, or run your own copy with Docker.</p>
            <a className="btn btn--primary" href={Site.repository}>Self-host it</a>
          </>
        )}
      </section>
    </>
  );
}

function Feature({ title, text }: { title: string; text: string }): JSX.Element {
  return (
    <div className="feature">
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
