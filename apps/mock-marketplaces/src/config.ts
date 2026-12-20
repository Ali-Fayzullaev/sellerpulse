import { z } from 'zod';
import { mockModeSchema } from './common/control.js';

const envSchema = z.object({
  /** 0.0.0.0 locally; :: on hosts whose private network is IPv6 (Railway). */
  LISTEN_HOST: z.string().min(1).default('0.0.0.0'),
  MOCK_WB_PORT: z.coerce.number().int().positive().default(4010),
  MOCK_OZON_PORT: z.coerce.number().int().positive().default(4020),
  MOCK_TELEGRAM_PORT: z.coerce.number().int().positive().default(4030),
  /** Not a secret: the token of the fake bot that only this mock accepts. */
  MOCK_TELEGRAM_TOKEN: z.string().min(1).default('123456:mock-bot-token'),
  MOCK_DEEPSEEK_PORT: z.coerce.number().int().positive().default(4040),
  /** Not a secret: the only key this mock accepts. */
  MOCK_DEEPSEEK_KEY: z.string().min(1).default('mock-deepseek-key'),
  /** Start mode; can be changed at runtime with POST /__mock/state. */
  MOCK_MODE: mockModeSchema.default('normal'),
  MOCK_RATE_LIMITS: z
    .enum(['on', 'off'])
    .default('on')
    .transform((v) => v === 'on'),
});

export type MockConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): MockConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}
