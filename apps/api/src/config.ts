import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  /** 0.0.0.0 locally; :: on hosts whose private network is IPv6 (Railway). */
  LISTEN_HOST: z.string().min(1).default('0.0.0.0'),
  /**
   * How many proxies stand in front of the api (Express trust proxy). 0: the socket address
   * is the client. Behind Vercel and Railway it is 2, so login limits count real visitors.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  /**
   * Public demo: sign-up needs no email, and a shared demo account with fictional shops
   * is created at start. Never turn it on with real marketplace keys.
   */
  DEMO_MODE: booleanString.default(false),
  DEMO_EMAIL: z.email().default('demo@example.test'),
  /** Not a secret: it is shown on the login page of the demo. */
  DEMO_PASSWORD: z.string().min(8).default('demo-password-123'),
  WEB_ORIGIN: z.url().default('http://localhost:3100'),
  /** Base URL for links in emails (verify email, reset password). */
  WEB_URL: z.url().default('http://localhost:3100'),
  /** Refresh cookie path as the browser sees it: /api/auth behind the site's proxy. */
  COOKIE_PATH: z.string().startsWith('/').default('/auth'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:16379'),
  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_SECURE: booleanString.optional(),
  /** Empty: emails are dropped (demo deploy without a mail service). */
  SMTP_URL: z.string().default('smtp://localhost:1025'),
  MAIL_FROM: z.string().default('SellerPulse <no-reply@sellerpulse.local>'),
  /** 32 random bytes in base64: encrypts seller API keys. */
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes encoded as base64'),
  OZON_API_URL: z.url().default('http://localhost:4020'),
  WB_COMMON_API_URL: z.url().default('http://localhost:4010/common-api'),
  WB_CONTENT_API_URL: z.url().default('http://localhost:4010/content-api'),
  WB_ANALYTICS_API_URL: z.url().default('http://localhost:4010/seller-analytics-api'),
  WB_FEEDBACKS_API_URL: z.url().default('http://localhost:4010/feedbacks-api'),
  MARKETPLACE_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  /**
   * Where the one-time link to the bot starts: https://t.me/<bot_username> for a real bot,
   * the mock chat page for the demo stack.
   */
  TELEGRAM_LINK_BASE: z.url().default('http://localhost:4030/chat'),
  /** DeepSeek (OpenAI format). The mock for development; https://api.deepseek.com for real. */
  DEEPSEEK_API_URL: z.url().default('http://localhost:4040'),
  /** Secret. Empty: AI drafts are off. */
  DEEPSEEK_API_KEY: z.string().default(''),
  DEEPSEEK_MODEL: z.string().min(1).default('deepseek-flash'),
  DEEPSEEK_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  AI_DAILY_LIMIT: z.coerce.number().int().min(0).default(20),
});

export type AppConfig = Omit<z.infer<typeof envSchema>, 'COOKIE_SECURE'> & {
  COOKIE_SECURE: boolean;
};

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    // Print only variable names and problems, never values.
    throw new Error(`Invalid environment: ${z.prettifyError(result.error)}`);
  }
  const data = result.data;
  return { ...data, COOKIE_SECURE: data.COOKIE_SECURE ?? data.NODE_ENV === 'production' };
}
