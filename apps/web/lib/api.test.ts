import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiUrl, postJson } from './api';

describe('apiUrl', () => {
  it('keeps a path base relative, for the site proxy', () => {
    expect(apiUrl('/auth/login', '/api')).toBe('/api/auth/login');
    expect(apiUrl('shops', '/api/')).toBe('/api/shops');
  });

  it('joins base and path', () => {
    expect(apiUrl('/health', 'http://api:3001')).toBe('http://api:3001/health');
  });

  it('keeps a base path', () => {
    expect(apiUrl('health', 'https://example.test/api/')).toBe('https://example.test/api/health');
  });
});

describe('postJson', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the API message', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ message: 'Готово' }), { status: 200 })),
    );
    expect(await postJson('/x', {})).toEqual({
      ok: true,
      status: 200,
      message: 'Готово',
      data: { message: 'Готово' },
    });
  });

  it('handles a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
    const result = await postJson('/x', {});
    expect(result.ok).toBe(false);
    expect(result.status).toBe(0);
  });
});

describe('session', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('sends only one refresh when many requests need it at once', async () => {
    const { refreshAccessToken } = await import('./api');
    const fetchMock = vi.fn().mockResolvedValue(json({ accessToken: 'new', expiresIn: 900 }));
    vi.stubGlobal('fetch', fetchMock);
    const tokens = await Promise.all([
      refreshAccessToken(),
      refreshAccessToken(),
      refreshAccessToken(),
    ]);
    expect(tokens).toEqual(['new', 'new', 'new']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refreshes on 401 and repeats the request with the new token', async () => {
    const { authFetch, setAccessToken } = await import('./api');
    setAccessToken('old');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ message: 'Нужен вход' }, 401))
      .mockResolvedValueOnce(json({ accessToken: 'new', expiresIn: 900 }))
      .mockResolvedValueOnce(json({ id: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await authFetch<{ id: number }>('/shops');
    expect(res.data).toEqual({ id: 1 });
    const headers = (call: number) =>
      fetchMock.mock.calls[call]?.[1]?.headers as Record<string, string>;
    expect(headers(0).authorization).toBe('Bearer old');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/auth/refresh');
    expect(headers(2).authorization).toBe('Bearer new');
  });

  it('reports a lost session when the refresh fails', async () => {
    const { authFetch, onSessionLost, setAccessToken } = await import('./api');
    setAccessToken('old');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ message: 'Нужен вход' }, 401)));
    const lost = vi.fn();
    onSessionLost(lost);
    const res = await authFetch('/shops');
    expect(res.status).toBe(401);
    expect(lost).toHaveBeenCalledOnce();
  });

  it('builds query strings without empty values', async () => {
    const { withQuery } = await import('./api');
    expect(withQuery('/orders', { status: 'BUYOUT', q: '', shopId: undefined, limit: 50 })).toBe(
      '/orders?status=BUYOUT&limit=50',
    );
  });
});
