import { describe, expect, it } from 'vitest';
import { volumeFor } from './volume';

const R = 4.5;

describe('volumeFor', () => {
  it('is 100 at and below 1 Tile', () => {
    expect(volumeFor(0, R)).toBe(100);
    expect(volumeFor(0.5, R)).toBe(100);
    expect(volumeFor(1, R)).toBe(100);
  });

  it('is linear between 1 Tile and Disconnect_Radius', () => {
    expect(volumeFor(2.75, R)).toBeCloseTo(50, 10);
    expect(volumeFor(1.875, R)).toBeCloseTo(75, 10);
    expect(volumeFor(3.625, R)).toBeCloseTo(25, 10);
  });

  it('is 0 at and beyond Disconnect_Radius', () => {
    expect(volumeFor(R, R)).toBe(0);
    expect(volumeFor(10, R)).toBe(0);
    expect(volumeFor(Infinity, R)).toBe(0);
  });

  it('is continuous near the boundaries', () => {
    expect(volumeFor(1.000001, R)).toBeCloseTo(100, 3);
    expect(volumeFor(R - 0.000001, R)).toBeCloseTo(0, 3);
  });

  it('is non-increasing in d and stays within [0, 100]', () => {
    let prev = Infinity;
    for (let d = 0; d <= 6; d += 0.05) {
      const v = volumeFor(d, R);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
    }
  });

  it('handles invalid input predictably', () => {
    expect(volumeFor(NaN, R)).toBe(0);
    expect(volumeFor(-3, R)).toBe(100);
    // No fade band: a step at 1 Tile.
    for (const r of [1, 0.5, -2, NaN]) {
      expect(volumeFor(1, r)).toBe(100);
      expect(volumeFor(1.01, r)).toBe(0);
    }
  });
});
