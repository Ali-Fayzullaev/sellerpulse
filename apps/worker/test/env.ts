import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Worker tests use their own database and Redis db, so they can run next to the api tests. */
export function testEnv(): Record<string, string> {
  const rootEnvFile = resolve(import.meta.dirname, '../../../.env');
  if (!process.env['TEST_DATABASE_URL'] && existsSync(rootEnvFile)) {
    process.loadEnvFile(rootEnvFile);
  }
  const e = process.env;
  const apiTestDb =
    e['TEST_DATABASE_URL'] ??
    `postgresql://${e['POSTGRES_USER'] ?? 'sellerpulse'}:${e['POSTGRES_PASSWORD'] ?? ''}` +
      `@localhost:${e['POSTGRES_HOST_PORT'] ?? '15432'}/sellerpulse_test`;
  const databaseUrl = apiTestDb.replace(/\/[^/]+$/, '/sellerpulse_test_worker');
  const redisBase = e['TEST_REDIS_URL'] ?? `redis://localhost:${e['REDIS_HOST_PORT'] ?? '16379'}/1`;
  const redisUrl = redisBase.replace(/\/\d+$/, '/2');

  return {
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
  };
}
