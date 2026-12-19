import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiUrl, postJson } from './api';

describe('apiUrl', () => {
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
    expect(await postJson('/x', {})).toEqual({ ok: true, status: 200, message: 'Готово' });
  });

  it('handles a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
    const result = await postJson('/x', {});
    expect(result.ok).toBe(false);
    expect(result.status).toBe(0);
  });
});
