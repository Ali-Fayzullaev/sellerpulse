import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Tests run the real mock server from source.
    alias: {
      '@sellerpulse/mock-marketplaces': fileURLToPath(
        new URL('../../apps/mock-marketplaces/src/servers.ts', import.meta.url),
      ),
    },
  },
});
