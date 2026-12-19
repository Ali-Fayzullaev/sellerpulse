import Fastify, { type FastifyInstance } from 'fastify';
import { healthResponse } from '@sellerpulse/shared';

// Two separate servers, like the real APIs live on separate hosts.
// Marketplace methods from docs/plan-v1.md are added in step 4.
export function buildWbServer(): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => healthResponse('mock-wb'));
  return app;
}

export function buildOzonServer(): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => healthResponse('mock-ozon'));
  return app;
}
