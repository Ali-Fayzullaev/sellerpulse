import { describe, expect, it } from 'vitest';
import { healthResponse, healthResponseSchema } from './health.js';
import { marketplaceSchema } from './marketplace.js';

describe('health', () => {
  it('builds a valid health response', () => {
    expect(healthResponseSchema.parse(healthResponse('api'))).toEqual({
      status: 'ok',
      service: 'api',
    });
  });

  it('rejects a wrong status', () => {
    expect(healthResponseSchema.safeParse({ status: 'down', service: 'api' }).success).toBe(false);
  });
});

describe('marketplace', () => {
  it('accepts only WB and OZON', () => {
    expect(marketplaceSchema.options).toEqual(['WB', 'OZON']);
    expect(marketplaceSchema.safeParse('YANDEX').success).toBe(false);
  });
});
