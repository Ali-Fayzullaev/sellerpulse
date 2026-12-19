import Fastify, { type FastifyInstance } from 'fastify';
import { healthResponse } from '@sellerpulse/shared';

export { buildDeepSeekServer, type DeepSeekMockMode } from './deepseek/server.js';
export { buildTelegramServer, type TelegramMockMode } from './telegram/server.js';
export { buildWbServer } from './wb/server.js';

// Ozon methods are added once their documentation pages are checked (docs/ozon/).
export function buildOzonServer(): FastifyInstance {
  const app = Fastify({ logger: false, forceCloseConnections: true });
  app.get('/health', async () => healthResponse('mock-ozon'));
  return app;
}
export * as wbData from './wb/data.js';
