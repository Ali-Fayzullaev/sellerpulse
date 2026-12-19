import { prepareTestDatabase } from '@sellerpulse/db/testing';
import { testEnv } from './env.js';

export default async function setup(): Promise<void> {
  await prepareTestDatabase(testEnv()['DATABASE_URL']!);
}
