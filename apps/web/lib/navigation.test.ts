import { describe, expect, it } from 'vitest';
import { HOME_AFTER_LOGIN, safeNext } from './navigation';

describe('safeNext', () => {
  it('keeps paths of this site', () => {
    expect(safeNext('/orders?status=BUYOUT')).toBe('/orders?status=BUYOUT');
  });

  it('refuses other sites and odd values', () => {
    for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', 'orders', '', null]) {
      expect(safeNext(bad)).toBe(HOME_AFTER_LOGIN);
    }
  });
});
