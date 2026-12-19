import { z } from 'zod';
import { mockModeSchema } from './common/control.js';

const envSchema = z.object({
  MOCK_WB_PORT: z.coerce.number().int().positive().default(4010),
  MOCK_OZON_PORT: z.coerce.number().int().positive().default(4020),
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
