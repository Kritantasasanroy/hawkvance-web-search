import { session } from './session.js';

/// The search API on this page's own origin (CloudFront passes /v1 to it).
export const apiBase = `${window.location.origin}/v1`;

export class ApiProblem extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiProblem';
    this.status = status;
    this.code = code;
  }
}

export type Allowance = {
  unlimited: boolean;
  daily: number | null;
  monthly: number | null;
  usedToday: number;
  usedThisMonth: number;
  remaining: number | null;
};

export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  totalRequests: number;
};

export type Account = {
  user: { email: string; unlimited: boolean; admin: boolean };
  allowance: Allowance;
  history: Array<{ day: string; credits: number; requests: number }>;
  keys: ApiKey[];
};

export type SearchResult = {
  title: string;
  url: string;
  content: string;
  score: number;
  published_date: string | null;
  engines: string[];
  raw_content?: string | null;
};

export type SearchAnswer = {
  query: string;
  results: SearchResult[];
  images: Array<{ url: string; description: string; source: string }>;
  response_time: number;
  usage: { credits: number; remaining: number | null };
};

export type ExtractAnswer = {
  results: Array<{ url: string; title: string; raw_content: string }>;
  failed_results: Array<{ url: string; error: string }>;
  response_time: number;
  usage: { credits: number; remaining: number | null };
};

export type SearchOptions = {
  query: string;
  search_depth: 'basic' | 'advanced';
  topic: 'general' | 'news';
  max_results: number;
  time_range?: 'day' | 'week' | 'month' | 'year';
  include_domains: string[];
  exclude_domains: string[];
  include_images: boolean;
  language: string;
  safe_search: 0 | 1 | 2;
};

/// The signed-in calls behind the console. A 401 means the session ended, so it signs out.
async function send<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
  const token = await session.token();
  if (token === null) {
    throw new ApiProblem(401, 'signed_out', 'You were signed out. Sign in again.');
  }
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiProblem(0, 'network', 'Could not reach the search API. Check your connection and try again.');
  }
  const payload = (await response.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } }) | null;
  if (!response.ok) {
    if (response.status === 401) {
      await session.signOut();
    }
    throw new ApiProblem(response.status, payload?.error?.code ?? 'error', payload?.error?.message ?? `The API answered ${response.status}.`);
  }
  return payload as T;
}

export type AccountListing = {
  id: string;
  email: string;
  unlimited: boolean;
  createdAt: string;
  lastSeenAt: string;
  usedThisMonth: number;
  activeKeys: number;
  suspendedAt: string | null;
  suspendedReason: string | null;
};

export const Admin = {
  accounts: () => send<{ accounts: AccountListing[] }>('GET', '/admin/accounts'),
  suspend: (id: string, reason: string | null) => send<{ accounts: AccountListing[] }>('POST', `/admin/accounts/${id}/suspend`, { reason }),
};

export const Console = {
  account: () => send<Account>('GET', '/account'),
  createKey: (name: string) => send<{ key: string; summary: ApiKey }>('POST', '/account/keys', { name }),
  renameKey: (id: string, name: string) => send<{ keys: ApiKey[] }>('PATCH', `/account/keys/${id}`, { name }),
  revokeKey: (id: string) => send<{ keys: ApiKey[] }>('POST', `/account/keys/${id}/revoke`),
  search: (options: SearchOptions) => send<SearchAnswer>('POST', '/account/search', options),
  extract: (urls: string[]) => send<ExtractAnswer>('POST', '/account/extract', { urls }),
};
