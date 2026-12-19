import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('uses defaults', () => {
    expect(loadConfig({})).toMatchObject({ API_PORT: 3001, NODE_ENV: 'development' });
  });

  it('rejects a bad port without printing the value', () => {
    expect(() => loadConfig({ API_PORT: 'secret-value' })).toThrow(/API_PORT/);
    expect(() => loadConfig({ API_PORT: 'secret-value' })).not.toThrow(/secret-value/);
  });
});
