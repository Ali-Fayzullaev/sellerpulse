import { z } from 'zod';

/**
 * Failure modes for testing the sync worker:
 * - normal: real behaviour, including rate limits
 * - slow: every response waits `slowMs`
 * - error429 / error500: every request fails with that status
 * - flaky: a share (`failRate`) of requests fail with 429 or 500
 * - invalidKey: every key is rejected with 401
 */
export const mockModeSchema = z.enum([
  'normal',
  'slow',
  'error429',
  'error500',
  'flaky',
  'invalidKey',
]);
export type MockMode = z.infer<typeof mockModeSchema>;

export const controlUpdateSchema = z.object({
  mode: mockModeSchema.optional(),
  slowMs: z.number().int().min(0).max(120_000).optional(),
  failRate: z.number().min(0).max(1).optional(),
  rateLimits: z.boolean().optional(),
});
export type ControlUpdate = z.infer<typeof controlUpdateSchema>;

export interface ControlState {
  mode: MockMode;
  slowMs: number;
  failRate: number;
  rateLimits: boolean;
}

export class MockControl {
  state: ControlState;

  constructor(private readonly defaults: ControlState) {
    this.state = { ...defaults };
  }

  update(patch: ControlUpdate): ControlState {
    this.state = { ...this.state, ...patch };
    return this.state;
  }

  reset(): ControlState {
    this.state = { ...this.defaults };
    return this.state;
  }
}
