import { z } from 'zod';

const minutes = (fallback: number) => z.coerce.number().positive().default(fallback);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:16379'),
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes encoded as base64'),
  OZON_API_URL: z.url().default('http://localhost:4020'),
  WB_COMMON_API_URL: z.url().default('http://localhost:4010/common-api'),
  WB_CONTENT_API_URL: z.url().default('http://localhost:4010/content-api'),
  WB_ANALYTICS_API_URL: z.url().default('http://localhost:4010/seller-analytics-api'),
  WB_FEEDBACKS_API_URL: z.url().default('http://localhost:4010/feedbacks-api'),
  MARKETPLACE_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  /** How often the scheduler looks for shops that are due. */
  SYNC_TICK_MS: z.coerce.number().int().positive().default(30_000),
  SYNC_CONCURRENCY: z.coerce.number().int().positive().default(4),
  SYNC_INTERVAL_PRODUCTS_MIN: minutes(60),
  /** WB updates the stock report every 30 minutes. */
  SYNC_INTERVAL_STOCKS_MIN: minutes(30),
  SYNC_INTERVAL_ORDERS_MIN: minutes(5),
  SYNC_INTERVAL_REVIEWS_MIN: minutes(15),
  WB_ORDER_FEED_PAGE: z.coerce.number().int().min(1).max(10_000).default(1000),
  /** Bot API base. The mock for development; https://api.telegram.org for a real bot. */
  TELEGRAM_API_URL: z.url().default('http://localhost:4030'),
  /** Secret from BotFather. Empty: the bot is off (events are still recorded). */
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  /** polling for development; webhook is added at deploy. */
  TELEGRAM_MODE: z.enum(['polling', 'off']).default('polling'),
  NOTIFY_TICK_MS: z.coerce.number().int().positive().default(10_000),
});

export type WorkerConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}
