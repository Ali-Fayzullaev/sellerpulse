import { loadConfig } from './config.js';
import {
  buildDeepSeekServer,
  buildOzonServer,
  buildTelegramServer,
  buildWbServer,
} from './servers.js';

const config = loadConfig();
const wb = buildWbServer({
  control: { mode: config.MOCK_MODE, rateLimits: config.MOCK_RATE_LIMITS },
});
const ozon = buildOzonServer();
const telegram = buildTelegramServer({ token: config.MOCK_TELEGRAM_TOKEN });
const deepseek = buildDeepSeekServer({ apiKey: config.MOCK_DEEPSEEK_KEY });

await wb.listen({ port: config.MOCK_WB_PORT, host: config.LISTEN_HOST });
await ozon.listen({ port: config.MOCK_OZON_PORT, host: config.LISTEN_HOST });
await telegram.listen({ port: config.MOCK_TELEGRAM_PORT, host: config.LISTEN_HOST });
await deepseek.listen({ port: config.MOCK_DEEPSEEK_PORT, host: config.LISTEN_HOST });
console.log(
  `mock WB on :${config.MOCK_WB_PORT} (mode ${config.MOCK_MODE}, rate limits ${config.MOCK_RATE_LIMITS ? 'on' : 'off'}), mock Ozon on :${config.MOCK_OZON_PORT}, mock Telegram on :${config.MOCK_TELEGRAM_PORT}, mock DeepSeek on :${config.MOCK_DEEPSEEK_PORT}`,
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void Promise.all([wb.close(), ozon.close(), telegram.close(), deepseek.close()]).then(() =>
      process.exit(0),
    );
  });
}
