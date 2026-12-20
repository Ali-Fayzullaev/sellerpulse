const DEFAULT_API_URL = 'http://localhost:3101';

/**
 * API URL from NEXT_PUBLIC_API_URL. An absolute base (http://localhost:3101) calls the API
 * directly; a path base (/api) goes through the site's own proxy, so cookies stay first-party.
 */
export function apiUrl(path: string, base = process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_API_URL) {
  const root = base.endsWith('/') ? base : `${base}/`;
  const rel = path.replace(/^\/+/, '');
  if (root.startsWith('/')) return `${root}${rel}`;
  return new URL(rel, root).toString();
}

export interface ApiResult {
  ok: boolean;
  status: number;
  message: string;
}

export interface ApiData<T> extends ApiResult {
  data: T | null;
  /** Machine-readable error code from the API, e.g. INVALID_API_KEY. */
  code?: string;
}

export const NETWORK_ERROR = 'Сервер недоступен, попробуйте позже';

async function send<T>(path: string, init: RequestInit): Promise<ApiData<T>> {
  try {
    const res = await fetch(apiUrl(path), { credentials: 'include', ...init });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const message =
      typeof body?.message === 'string' ? body.message : res.ok ? '' : `Ошибка ${res.status}`;
    const code = typeof body?.code === 'string' ? body.code : undefined;
    return {
      ok: res.ok,
      status: res.status,
      message,
      data: res.ok ? (body as T) : null,
      ...(code ? { code } : {}),
    };
  } catch {
    return { ok: false, status: 0, message: NETWORK_ERROR, data: null };
  }
}

const jsonInit = (method: string, body: unknown, headers: HeadersInit = {}): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

/** POSTs JSON without a login and returns the API message (and body, for extra flags). */
export async function postJson(
  path: string,
  body: unknown,
): Promise<ApiResult & { data: unknown }> {
  const { ok, status, message, data } = await send(path, jsonInit('POST', body));
  return { ok, status, message, data };
}

// ---------- session ----------

/*
 * The access token lives only in memory (not in localStorage, where any injected
 * script could read it). The refresh token is an httpOnly cookie the page never sees.
 */
let accessToken: string | null = null;
let refreshing: Promise<string | null> | null = null;
const lostListeners = new Set<() => void>();

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Called when the session ends unexpectedly (refresh failed). */
export function onSessionLost(listener: () => void): () => void {
  lostListeners.add(listener);
  return () => lostListeners.delete(listener);
}

/**
 * Gets a new access token with the refresh cookie.
 *
 * Every refresh rotates the cookie, and presenting an already-used cookie logs the
 * whole family out. So refreshes must never overlap: one shared promise inside the
 * tab, and a Web Lock across tabs (the second tab then sends the already-rotated cookie).
 */
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= withLock('sellerpulse-refresh', async () => {
    const res = await send<{ accessToken: string }>('/auth/refresh', { method: 'POST' });
    accessToken = res.ok && res.data ? res.data.accessToken : null;
    return accessToken;
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? (locks.request(name, fn) as Promise<T>) : fn();
}

export type Query = Record<string, string | number | undefined | null>;

export function withQuery(path: string, query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Request with the access token; on 401 refreshes once and repeats. */
export async function authFetch<T>(
  path: string,
  options: { method?: string; body?: unknown; query?: Query } = {},
): Promise<ApiData<T>> {
  const url = withQuery(path, options.query);
  const build = (): RequestInit => {
    const auth: Record<string, string> = accessToken
      ? { authorization: `Bearer ${accessToken}` }
      : {};
    return options.body === undefined
      ? { method: options.method ?? 'GET', headers: auth }
      : jsonInit(options.method ?? 'POST', options.body, auth);
  };

  let res = await send<T>(url, build());
  if (res.status !== 401) return res;

  if (await refreshAccessToken()) {
    res = await send<T>(url, build());
    if (res.status !== 401) return res;
  }
  accessToken = null;
  for (const listener of lostListeners) listener();
  return res;
}

export async function login(email: string, password: string): Promise<ApiData<unknown>> {
  const res = await send<{ accessToken: string }>(
    '/auth/login',
    jsonInit('POST', { email, password }),
  );
  if (res.ok && res.data) accessToken = res.data.accessToken;
  return res;
}

export async function logout(): Promise<void> {
  await send('/auth/logout', { method: 'POST' });
  accessToken = null;
}
