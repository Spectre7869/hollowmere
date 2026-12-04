import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { reactionFloat } from './reactions';

const time = fc.double({ min: 0, max: 2000, noNaN: true });

describe('reactionFloat', () => {
  // Feature: hollowmere, Property 67: Reaction float curve
  // **Validates: Requirements 47.4, 47.7, 47.10**
  it('Property 67: Reaction float curve', () => {
    // Endpoints.
    for (const lightsOn of [false, true]) {
      expect(reactionFloat(0, lightsOn)).toEqual({ dy: 0, alpha: 1 });
      expect(reactionFloat(2000, lightsOn)).toEqual({ dy: lightsOn ? 0 : 24, alpha: 0 });
    }

    fc.assert(
      fc.property(time, time, fc.boolean(), (a, b, lightsOn) => {
        const [t1, t2] = a <= b ? [a, b] : [b, a];
        const f1 = reactionFloat(t1, lightsOn);
        const f2 = reactionFloat(t2, lightsOn);
        // Bounds.
        for (const f of [f1, f2]) {
          expect(f.dy).toBeGreaterThanOrEqual(0);
          expect(f.dy).toBeLessThanOrEqual(24);
          expect(f.alpha).toBeGreaterThanOrEqual(0);
          expect(f.alpha).toBeLessThanOrEqual(1);
          if (lightsOn) expect(f.dy).toBe(0);
        }
        // Monotonicity: dy never decreases, alpha never increases.
        expect(f2.dy).toBeGreaterThanOrEqual(f1.dy);
        expect(f2.alpha).toBeLessThanOrEqual(f1.alpha);
        // Lights_On changes only the movement, never the fade.
        expect(reactionFloat(t1, !lightsOn).alpha).toBe(f1.alpha);
      }),
      { numRuns: 300 },
    );

    // Beyond 2000 ms the values hold at their 2000 ms values.
    fc.assert(
      fc.property(fc.double({ min: 2000, max: 1e9, noNaN: true }), fc.boolean(), (t, lightsOn) => {
        expect(reactionFloat(t, lightsOn)).toEqual(reactionFloat(2000, lightsOn));
      }),
      { numRuns: 100 },
    );
  });
});
