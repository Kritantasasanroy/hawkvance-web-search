import { useEffect, useState } from 'react';

/// The site's own details, set at build time (see web/.env.example).
export const Site = {
  name: import.meta.env.VITE_SITE_NAME ?? 'HawkVance Web Search',
  contact: import.meta.env.VITE_CONTACT_EMAIL ?? '',
  repository: import.meta.env.VITE_REPOSITORY_URL ?? 'https://github.com/Kritantasasanroy/hawkvance-web-search',
};

/// What this server enforces, from GET /v1/meta.
export type Meta = {
  signIn: boolean;
  allowance: { daily: number; monthly: number };
  keysPerAccount: number;
  requestsPerMinute: number;
  contact: string | null;
};

const defaults: Meta = { signIn: true, allowance: { daily: 1000, monthly: 30000 }, keysPerAccount: 10, requestsPerMinute: 60, contact: null };
let loaded: Promise<Meta> | null = null;

export function useMeta(): Meta {
  const [meta, setMeta] = useState<Meta>(defaults);
  useEffect(() => {
    loaded ??= fetch('/v1/meta', { headers: { accept: 'application/json' } })
      .then(async (response) => (response.ok ? ((await response.json()) as Meta) : defaults))
      .catch(() => defaults);
    let live = true;
    void loaded.then((value) => {
      if (live) {
        setMeta(value);
      }
    });
    return () => {
      live = false;
    };
  }, []);
  return meta;
}

/// Where to write: the site's own address if it has one, else the server's.
export function contactOf(meta: Meta): string {
  return Site.contact !== '' ? Site.contact : (meta.contact ?? '');
}
