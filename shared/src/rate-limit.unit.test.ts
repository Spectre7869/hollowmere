import { describe, expect, it } from 'vitest';
import { RATE_LIMITS, slidingWindowCheck, type SlidingWindow } from './rate-limit';

const limit = { max: 2, windowMs: 1000 };

describe('slidingWindowCheck', () => {
  it('allows up to max and records each accepted time', () => {
    const a = slidingWindowCheck([], 0, limit);
    const b = slidingWindowCheck(a.state, 10, limit);
    expect(a).toEqual({ allowed: true, state: [0], retryAfterMs: 0 });
    expect(b.allowed).toBe(true);
    expect(b.state).toEqual([0, 10]);
  });

  it('a request at now - windowMs no longer counts', () => {
    const state: SlidingWindow = [0, 500];
    expect(slidingWindowCheck(state, 999, limit).allowed).toBe(false);
    const r = slidingWindowCheck(state, 1000, limit);
    expect(r.allowed).toBe(true);
    expect(r.state).toEqual([500, 1000]);
  });

  it('a rejection leaves the state unchanged', () => {
    const state: SlidingWindow = [100, 200];
    const r = slidingWindowCheck(state, 300, limit);
    expect(r.allowed).toBe(false);
    expect(r.state).toBe(state);
    expect(state).toEqual([100, 200]);
  });

  it('retryAfterMs is the time until the oldest counted request leaves', () => {
    const r = slidingWindowCheck([100, 200], 300, limit);
    expect(r.retryAfterMs).toBe(800);
    expect(slidingWindowCheck([100, 200], 1099, limit).retryAfterMs).toBe(1);
    expect(slidingWindowCheck([100, 200], 1100, limit).allowed).toBe(true);
  });
});

describe('RATE_LIMITS (Requirement 56.1)', () => {
  it.each([
    ['waveTarget', 1, 10_000],
    ['waveAll', 10, 60_000],
    ['knockArea', 1, 10_000],
    ['knockAll', 6, 60_000],
    ['ringTarget', 1, 30_000],
    ['ringAll', 6, 60_000],
    ['trickTarget', 1, 10_000],
    ['trickAll', 10, 60_000],
    ['reaction', 6, 3_000],
    ['chatReaction', 10, 5_000],
    ['channelCreate', 3, 600_000],
    ['desk', 10, 60_000],
    ['admin', 20, 60_000],
    ['upload', 10, 60_000],
    ['chat', 5, 2_000],
  ] as const)('%s is %i per %i ms', (name, max, windowMs) => {
    expect(RATE_LIMITS[name]).toEqual({ max, windowMs });
  });

  it('has no unlisted buckets', () => {
    expect(Object.keys(RATE_LIMITS)).toHaveLength(15);
  });
});
