import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import pg from 'pg';
import { testEnv } from './env.js';

/** Creates the test database if needed and applies migrations. */
export default async function setup(): Promise<void> {
  const { DATABASE_URL } = testEnv();
  const url = new URL(DATABASE_URL!);
  const dbName = url.pathname.slice(1);

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${dbName.replaceAll('"', '')}"`);
    }
  } finally {
    await admin.end();
  }

  const dbPackage = resolve(import.meta.dirname, '../../../packages/db');
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    cwd: dbPackage,
    env: { ...process.env, DATABASE_URL },
    stdio: 'pipe',
  });
}
