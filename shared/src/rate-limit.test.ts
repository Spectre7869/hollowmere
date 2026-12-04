import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RATE_LIMITS, slidingWindowCheck, type RateLimit, type SlidingWindow } from './rate-limit';

// Feature: hollowmere, Property 75: Rate limiter behavior
// **Validates: Requirements 56.1, 56.2, 56.6**

type Gap = { kind: 'zero' } | { kind: 'edge'; delta: number } | { kind: 'free'; value: number };

const gapArb: fc.Arbitrary<Gap> = fc.oneof(
  fc.constant<Gap>({ kind: 'zero' }),
  fc.record({ kind: fc.constant('edge' as const), delta: fc.integer({ min: -1, max: 1 }) }),
  fc.record({ kind: fc.constant('free' as const), value: fc.integer({ min: 0, max: 5_000 }) }),
);

const limitArb: fc.Arbitrary<RateLimit> = fc.record({
  max: fc.integer({ min: 1, max: 8 }),
  windowMs: fc.integer({ min: 1, max: 3_000 }),
});

const scenarioArb = fc.record({
  limit: limitArb,
  start: fc.integer({ min: 0, max: 1_000_000 }),
  gaps: fc.array(gapArb, { minLength: 1, maxLength: 60 }),
});

function gapValue(gap: Gap, windowMs: number): number {
  if (gap.kind === 'zero') return 0;
  if (gap.kind === 'edge') return Math.max(0, windowMs + gap.delta);
  return gap.value;
}

describe('Property 75: Rate limiter behavior', () => {
  it('matches a brute-force model for any limit and non-decreasing request times', () => {
    fc.assert(
      fc.property(scenarioArb, ({ limit, start, gaps }) => {
        let state: SlidingWindow = [];
        const accepted: number[] = [];
        let now = start;
        for (const gap of gaps) {
          now += gapValue(gap, limit.windowMs);

          const counted = accepted.filter((t) => t > now - limit.windowMs && t <= now);
          const expectAllowed = counted.length < limit.max;

          const before = state;
          const beforeCopy = [...state];
          const result = slidingWindowCheck(state, now, limit);

          expect(result.allowed).toBe(expectAllowed);
          expect(before).toEqual(beforeCopy);

          if (expectAllowed) {
            expect(result.retryAfterMs).toBe(0);
            // State gains exactly the new request; only expired entries may be dropped.
            expect(result.state).toEqual([...counted, now]);
            accepted.push(now);
          } else {
            expect(result.state).toBe(before);
            expect(result.state).toEqual(beforeCopy);
            const oldest = Math.min(...counted);
            expect(result.retryAfterMs).toBe(oldest + limit.windowMs - now);
            expect(result.retryAfterMs).toBeGreaterThan(0);
            expect(result.retryAfterMs).toBeLessThanOrEqual(limit.windowMs);
          }
          state = result.state;
        }

        // Never more than max accepted requests in any window of windowMs.
        for (const t of accepted) {
          const inWindow = accepted.filter((a) => a > t - limit.windowMs && a <= t);
          expect(inWindow.length).toBeLessThanOrEqual(limit.max);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('allows a request again exactly at now + retryAfterMs and not one millisecond earlier', () => {
    fc.assert(
      fc.property(limitArb, fc.integer({ min: 0, max: 10_000 }), (limit, start) => {
        let state: SlidingWindow = [];
        for (let i = 0; i < limit.max; i += 1) {
          state = slidingWindowCheck(state, start, limit).state;
        }
        const rejected = slidingWindowCheck(state, start, limit);
        expect(rejected.allowed).toBe(false);
        const wait = rejected.retryAfterMs;
        expect(wait).toBe(limit.windowMs);
        expect(slidingWindowCheck(state, start + wait - 1, limit).allowed).toBe(false);
        expect(slidingWindowCheck(state, start + wait, limit).allowed).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('RATE_LIMITS holds every bucket of Requirement 56.1', () => {
    const expected: Record<string, RateLimit> = {
      waveTarget: { max: 1, windowMs: 10_000 },
      waveAll: { max: 10, windowMs: 60_000 },
      knockArea: { max: 1, windowMs: 10_000 },
      knockAll: { max: 6, windowMs: 60_000 },
      ringTarget: { max: 1, windowMs: 30_000 },
      ringAll: { max: 6, windowMs: 60_000 },
      trickTarget: { max: 1, windowMs: 10_000 },
      trickAll: { max: 10, windowMs: 60_000 },
      reaction: { max: 6, windowMs: 3_000 },
      chatReaction: { max: 10, windowMs: 5_000 },
      channelCreate: { max: 3, windowMs: 600_000 },
      desk: { max: 10, windowMs: 60_000 },
      admin: { max: 20, windowMs: 60_000 },
      upload: { max: 10, windowMs: 60_000 },
      chat: { max: 5, windowMs: 2_000 },
    };
    expect(Object.keys(RATE_LIMITS).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, limit] of Object.entries(expected)) {
      expect(RATE_LIMITS[name as keyof typeof RATE_LIMITS], name).toEqual(limit);
    }
  });
});
