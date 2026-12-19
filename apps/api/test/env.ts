import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Environment for api tests. Uses a separate `sellerpulse_test` database and Redis db 1,
 * so tests never touch development data. In CI, TEST_DATABASE_URL and TEST_REDIS_URL are set.
 */
export function testEnv(): Record<string, string> {
  const rootEnvFile = resolve(import.meta.dirname, '../../../.env');
  if (!process.env['TEST_DATABASE_URL'] && existsSync(rootEnvFile)) {
    process.loadEnvFile(rootEnvFile);
  }
  const e = process.env;
  const databaseUrl =
    e['TEST_DATABASE_URL'] ??
    `postgresql://${e['POSTGRES_USER'] ?? 'sellerpulse'}:${e['POSTGRES_PASSWORD'] ?? ''}` +
      `@localhost:${e['POSTGRES_HOST_PORT'] ?? '15432'}/sellerpulse_test`;
  const redisUrl = e['TEST_REDIS_URL'] ?? `redis://localhost:${e['REDIS_HOST_PORT'] ?? '16379'}/1`;

  return {
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    JWT_ACCESS_SECRET: 'test-only-secret-not-used-anywhere-else-0123456789',
    WEB_URL: 'http://web.test',
    WEB_ORIGIN: 'http://web.test',
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  };
}
