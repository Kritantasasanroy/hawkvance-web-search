import { useEffect, useState } from 'react';
import { AuthPage } from './pages/Auth.js';
import { ConsolePage } from './pages/Console.js';
import { DocsPage } from './pages/Docs.js';
import { go, routeFrom, type Route } from './nav.js';
import { Site } from './site.js';
import { HomePage } from './pages/Home.js';
import { session, signInConfigured, type Person } from './session.js';

export function App(): JSX.Element {
  const [route, setRoute] = useState<Route>(() => routeFrom(window.location.hash));
  const [person, setPerson] = useState<Person | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    document.title = Site.name;
  }, []);

  useEffect(() => {
    const follow = () => setRoute(routeFrom(window.location.hash));
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  useEffect(() => {
    const stop = session.subscribe(setPerson);
    session
      .token()
      .catch(() => null)
      .finally(() => {
        setPerson(session.person);
        setChecking(false);
      });
    return stop;
  }, []);

  // Signed in, the sign-in pages lead to the console; signed out, the console leads to sign-in.
  useEffect(() => {
    if (checking) {
      return;
    }
    if (route.page === 'console' && person === null) {
      go('#/signin');
    } else if (route.page === 'auth' && person !== null) {
      go('#/console/overview');
    }
  }, [checking, person, route]);

  return (
    <div className="site">
      <TopBar person={person} route={route} />
      <main>
        {route.page === 'home' && <HomePage signedIn={person !== null} />}
        {route.page === 'docs' && <DocsPage />}
        {route.page === 'auth' && <AuthPage mode={route.mode} email={route.email} />}
        {route.page === 'console' && person !== null && <ConsolePage tab={route.tab} person={person} />}
        {route.page === 'console' && person === null && <div className="loading">Checking your sign-in…</div>}
      </main>
      <Footer />
    </div>
  );
}

function TopBar({ person, route }: { person: Person | null; route: Route }): JSX.Element {
  return (
    <header className="topbar">
      <div className="topbar__inner">
        <a className="brand" href="#/">
          <img src="/logo.png" alt="" width={26} height={26} />
          <strong>{Site.name}</strong>
        </a>
        <nav className="topbar__nav" aria-label="Main">
          <a href="#/" className={route.page === 'home' ? 'is-current' : ''}>Overview</a>
          <a href="#/docs" className={route.page === 'docs' ? 'is-current' : ''}>Docs</a>
          <a href={Site.repository} target="_blank" rel="noreferrer noopener">GitHub</a>
          {!signInConfigured ? null : person === null ? (
            <>
              <a href="#/signin" className={route.page === 'auth' && route.mode === 'signin' ? 'is-current' : ''}>Sign in</a>
              <a href="#/register" className="btn btn--primary btn--small">Get an API key</a>
            </>
          ) : (
            <>
              <a href="#/console/overview" className={route.page === 'console' ? 'is-current' : ''}>Console</a>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                title={person.email}
                onClick={() => {
                  void session.signOut().then(() => go('#/'));
                }}
              >
                Sign out
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function Footer(): JSX.Element {
  return (
    <footer className="footer">
      <div className="footer__inner">
        <span>{Site.name}</span>
        <span>Searches are counted, never stored.</span>
        <a href={Site.repository} target="_blank" rel="noreferrer noopener">Open source, MIT licence</a>
        {Site.contact !== '' && <a href={`mailto:${Site.contact}`}>{Site.contact}</a>}
      </div>
    </footer>
  );
}
