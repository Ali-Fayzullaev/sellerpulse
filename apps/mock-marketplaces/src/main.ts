import { loadConfig } from './config.js';
import { buildOzonServer, buildWbServer } from './servers.js';

const config = loadConfig();
const wb = buildWbServer({
  control: { mode: config.MOCK_MODE, rateLimits: config.MOCK_RATE_LIMITS },
});
const ozon = buildOzonServer();

await wb.listen({ port: config.MOCK_WB_PORT, host: '0.0.0.0' });
await ozon.listen({ port: config.MOCK_OZON_PORT, host: '0.0.0.0' });
console.log(
  `mock WB on :${config.MOCK_WB_PORT} (mode ${config.MOCK_MODE}, rate limits ${config.MOCK_RATE_LIMITS ? 'on' : 'off'}), mock Ozon on :${config.MOCK_OZON_PORT}`,
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void Promise.all([wb.close(), ozon.close()]).then(() => process.exit(0));
  });
}
