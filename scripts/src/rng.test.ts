import { describe, expect, it } from 'vitest';
import { createRng, hashSeed } from './rng';

const take = (seed: number | string, n: number): number[] => {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => rng.next());
};

describe('createRng', () => {
  it('produces the same sequence for the same numeric seed', () => {
    expect(take(42, 50)).toEqual(take(42, 50));
  });

  it('produces the same sequence for the same string seed', () => {
    expect(take('tiles', 50)).toEqual(take('tiles', 50));
    expect(take('tiles', 10)).toEqual(take(hashSeed('tiles'), 10));
  });

  it('produces different sequences for different seeds', () => {
    expect(take('tiles', 10)).not.toEqual(take('icons', 10));
  });

  it('keeps next() in [0, 1) and int() within inclusive bounds', () => {
    const rng = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const f = rng.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = rng.int(-3, 3);
      expect(Number.isInteger(n) && n >= -3 && n <= 3).toBe(true);
    }
  });

  it('pick() returns an element and rejects empty arrays', () => {
    const rng = createRng(1);
    expect(['a', 'b', 'c']).toContain(rng.pick(['a', 'b', 'c']));
    expect(() => rng.pick([])).toThrow(RangeError);
  });
});
