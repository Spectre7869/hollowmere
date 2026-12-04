import { describe, expect, it } from 'vitest';
import { RATE_LIMITS } from '@hollowmere/shared';
import { createRateLimits } from './rate-limits';

function setup() {
  const clock = { t: 1_000_000 };
  return { clock, limits: createRateLimits(() => clock.t) };
}

describe('createRateLimits', () => {
  it('allows `max` requests per window and then reports retryAfterMs', () => {
    const { clock, limits } = setup();
    const { max, windowMs } = RATE_LIMITS.reaction;
    for (let i = 0; i < max; i += 1) {
      expect(limits.check('reaction', 'u1')).toEqual({ allowed: true, retryAfterMs: 0 });
      clock.t += 10;
    }
    const rejected = limits.check('reaction', 'u1');
    expect(rejected.allowed).toBe(false);
    // The oldest counted request was made `max * 10` ms ago.
    expect(rejected.retryAfterMs).toBe(windowMs - max * 10);
    clock.t += rejected.retryAfterMs;
    expect(limits.check('reaction', 'u1').allowed).toBe(true);
  });

  it('keeps one bucket per User and per name, and counts a rejection as nothing', () => {
    const { clock, limits } = setup();
    expect(limits.check('ringTarget', 'u1', 'u2').allowed).toBe(true);
    expect(limits.check('ringTarget', 'u1', 'u2').allowed).toBe(false);
    expect(limits.check('ringTarget', 'u1', 'u3').allowed).toBe(true); // other target
    expect(limits.check('ringTarget', 'u9', 'u2').allowed).toBe(true); // other User
    expect(limits.check('waveTarget', 'u1', 'u2').allowed).toBe(true); // other bucket
    clock.t += RATE_LIMITS.ringTarget.windowMs;
    expect(limits.check('ringTarget', 'u1', 'u2').allowed).toBe(true);
  });

  it('does not confuse ids that contain separators', () => {
    const { limits } = setup();
    expect(limits.check('ringTarget', 'a:b', 'c').allowed).toBe(true);
    expect(limits.check('ringTarget', 'a', 'b:c').allowed).toBe(true);
  });

  it('prunes buckets whose requests have left the window', () => {
    const { clock, limits } = setup();
    limits.check('admin', 'u1');
    clock.t += RATE_LIMITS.admin.windowMs;
    limits.prune();
    expect(limits.check('admin', 'u1')).toEqual({ allowed: true, retryAfterMs: 0 });
  });
});
