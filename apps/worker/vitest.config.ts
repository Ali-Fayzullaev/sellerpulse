import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { testEnv } from './test/env.js';

export default defineConfig({
  // SWC emits decorator metadata, which NestJS dependency injection needs.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: {
    // Sync tests run against the real mock server from source.
    alias: {
      '@sellerpulse/mock-marketplaces': fileURLToPath(
        new URL('../mock-marketplaces/src/servers.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    env: testEnv(),
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
