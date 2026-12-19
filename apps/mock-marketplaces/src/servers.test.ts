import { describe, expect, it } from 'vitest';
import { buildOzonServer, buildWbServer } from './servers.js';

describe('mock servers', () => {
  it('WB answers /health', async () => {
    const res = await buildWbServer().inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'mock-wb' });
  });

  it('Ozon answers /health', async () => {
    const res = await buildOzonServer().inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'mock-ozon' });
  });

  it('unknown route is 404', async () => {
    const res = await buildWbServer().inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
  });
});
