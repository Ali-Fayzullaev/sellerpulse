import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { testEnv } from './test/env.js';

export default defineConfig({
  // SWC emits decorator metadata, which NestJS dependency injection needs.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    env: testEnv(),
    globalSetup: ['test/global-setup.ts'],
    // e2e tests share one database, so files run one after another.
    fileParallelism: false,
    hookTimeout: 30_000,
  },
});
