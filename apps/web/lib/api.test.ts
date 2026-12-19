import { describe, expect, it } from 'vitest';
import { apiUrl } from './api';

describe('apiUrl', () => {
  it('joins base and path', () => {
    expect(apiUrl('/health', 'http://api:3001')).toBe('http://api:3001/health');
  });

  it('keeps a base path', () => {
    expect(apiUrl('health', 'https://example.test/api/')).toBe('https://example.test/api/health');
  });
});
