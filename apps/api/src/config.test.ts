import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const required = {
  DATABASE_URL: 'postgresql://u@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('uses defaults', () => {
    expect(loadConfig(required)).toMatchObject({
      API_PORT: 3001,
      NODE_ENV: 'development',
      COOKIE_SECURE: false,
      ACCESS_TOKEN_TTL_SEC: 900,
    });
  });

  it('makes cookies secure in production by default', () => {
    expect(loadConfig({ ...required, NODE_ENV: 'production' }).COOKIE_SECURE).toBe(true);
  });

  it('rejects a short JWT secret without printing it', () => {
    const env = { ...required, JWT_ACCESS_SECRET: 'tiny-secret' };
    expect(() => loadConfig(env)).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadConfig(env)).not.toThrow(/tiny-secret/);
  });

  it('requires DATABASE_URL', () => {
    expect(() => loadConfig({ JWT_ACCESS_SECRET: required.JWT_ACCESS_SECRET })).toThrow(
      /DATABASE_URL/,
    );
  });
});
