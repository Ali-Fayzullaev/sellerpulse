import { describe, expect, it } from 'vitest';
import { niceTicks } from './chart';

describe('niceTicks', () => {
  it('covers the maximum with round steps', () => {
    expect(niceTicks(10)).toEqual([0, 5, 10]);
    expect(niceTicks(87)).toEqual([0, 50, 100]);
    expect(niceTicks(123_456)).toEqual([0, 50_000, 100_000, 150_000]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
  });

  it('gives an axis to an empty chart', () => {
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it('works with fractions', () => {
    expect(niceTicks(0.7)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
  });
});
