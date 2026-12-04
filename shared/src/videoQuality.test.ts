import { describe, expect, it } from 'vitest';
import {
  RESOLUTION_RETRY_DELAYS_MS,
  RESOLUTION_RETRY_STEADY_MS,
  resolutionRetryDelayMs,
  videoQualityTarget,
} from './videoQuality';

describe('videoQualityTarget', () => {
  it('reduces at 9 or more and restores at 6 or fewer', () => {
    for (const reduced of [false, true]) {
      expect(videoQualityTarget(9, reduced)).toBe('reduced');
      expect(videoQualityTarget(20, reduced)).toBe('reduced');
      expect(videoQualityTarget(6, reduced)).toBe('full');
      expect(videoQualityTarget(0, reduced)).toBe('full');
    }
  });

  it('keeps the current state at 7 and 8', () => {
    for (const count of [7, 8]) {
      expect(videoQualityTarget(count, true)).toBe('reduced');
      expect(videoQualityTarget(count, false)).toBe('full');
    }
  });
});

describe('resolutionRetryDelayMs', () => {
  it('follows 1 s, 2 s, 4 s, then 15 s with no cap', () => {
    expect(RESOLUTION_RETRY_DELAYS_MS).toEqual([1000, 2000, 4000]);
    expect([1, 2, 3, 4, 5, 1000].map(resolutionRetryDelayMs)).toEqual([
      1000,
      2000,
      4000,
      RESOLUTION_RETRY_STEADY_MS,
      RESOLUTION_RETRY_STEADY_MS,
      RESOLUTION_RETRY_STEADY_MS,
    ]);
  });
});
