import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const required = {
  DATABASE_URL: 'postgresql://u@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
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

  it('rejects an encryption key of the wrong size without printing it', () => {
    const env = { ...required, ENCRYPTION_KEY: Buffer.from('short-key-value').toString('base64') };
    expect(() => loadConfig(env)).toThrow(/ENCRYPTION_KEY/);
    expect(() => loadConfig(env)).not.toThrow(new RegExp(env.ENCRYPTION_KEY));
  });

  it('requires DATABASE_URL', () => {
    expect(() => loadConfig({ ...required, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });
});
