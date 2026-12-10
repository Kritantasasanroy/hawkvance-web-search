import type { AuthMode } from './pages/Auth.js';
import type { ConsoleTab } from './pages/Console.js';

/// Routes live in the hash, so the static host serves one page and never has to turn the API's
/// own errors into it.
export type Route =
  | { page: 'home' }
  | { page: 'docs' }
  | { page: 'auth'; mode: AuthMode; email: string }
  | { page: 'console'; tab: ConsoleTab };

const tabs: ReadonlyArray<ConsoleTab> = ['overview', 'keys', 'playground', 'docs', 'admin'];

export function routeFrom(hash: string): Route {
  const [path = '', search = ''] = hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/');
  const email = new URLSearchParams(search).get('email') ?? '';
  switch (parts[0]) {
    case 'signin':
      return { page: 'auth', mode: 'signin', email };
    case 'register':
      return { page: 'auth', mode: 'register', email };
    case 'verify':
      return { page: 'auth', mode: 'verify', email };
    case 'reset':
      return { page: 'auth', mode: 'reset', email };
    case 'docs':
      return { page: 'docs' };
    case 'console': {
      const tab = tabs.find((entry) => entry === parts[1]) ?? 'overview';
      return { page: 'console', tab };
    }
    default:
      return { page: 'home' };
  }
}


/// Moves to another page of the site; routes live in the hash.
export function go(hash: string): void {
  window.location.hash = hash;
  window.scrollTo(0, 0);
}
