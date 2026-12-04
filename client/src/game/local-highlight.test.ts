import { describe, expect, it } from 'vitest';
import { localHighlightPixels } from './local-highlight';

describe('localHighlightPixels', () => {
  const pixels = localHighlightPixels();

  it('lists each pixel once, inside the 32×32 frame', () => {
    expect(new Set(pixels.map(([x, y]) => `${x},${y}`)).size).toBe(pixels.length);
    for (const [x, y] of pixels) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(32);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(32);
    }
  });

  it('is a small ring in the lower half of the frame, symmetric left to right', () => {
    expect(pixels.length).toBeGreaterThan(20);
    expect(pixels.length).toBeLessThan(60);
    for (const [, y] of pixels) expect(y).toBeGreaterThan(16);
    const set = new Set(pixels.map(([x, y]) => `${x},${y}`));
    for (const [x, y] of pixels) expect(set.has(`${32 - x},${y}`)).toBe(true);
  });
});
