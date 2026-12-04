/**
 * Per-User sliding-window buckets over `slidingWindowCheck` and `RATE_LIMITS` (Req 56.1–56.3).
 * Counters are keyed by User id (plus an optional sub-key such as a target id or an Area
 * name), so a User's second session shares the first session's counters, and they live in
 * memory for the life of the room.
 */
import {
  RATE_LIMITS,
  slidingWindowCheck,
  type RateLimitName,
  type SlidingWindow,
} from '@hollowmere/shared';

export interface RateCheck {
  allowed: boolean;
  /** 0 when allowed; otherwise the time until the oldest counted request leaves the window. */
  retryAfterMs: number;
}

export interface RateLimits {
  /**
   * Counts one request in the `name` bucket of `userId` (and of `subKey`, when the limit
   * is per target or per Area) and says whether it is allowed. A rejection counts nothing.
   */
  check(name: RateLimitName, userId: string, subKey?: string): RateCheck;
  /** Drops buckets whose requests have all left their windows. */
  prune(): void;
}

export function createRateLimits(now: () => number = Date.now): RateLimits {
  const buckets = new Map<RateLimitName, Map<string, SlidingWindow>>();
  const bucketOf = (name: RateLimitName): Map<string, SlidingWindow> => {
    let bucket = buckets.get(name);
    if (bucket === undefined) {
      bucket = new Map();
      buckets.set(name, bucket);
    }
    return bucket;
  };
  return {
    check(name, userId, subKey) {
      // JSON keeps ids that contain separators from colliding.
      const key =
        subKey === undefined ? JSON.stringify([userId]) : JSON.stringify([userId, subKey]);
      const bucket = bucketOf(name);
      const result = slidingWindowCheck(bucket.get(key) ?? [], now(), RATE_LIMITS[name]);
      if (result.allowed) bucket.set(key, result.state);
      return { allowed: result.allowed, retryAfterMs: result.retryAfterMs };
    },
    prune() {
      const at = now();
      for (const [name, bucket] of buckets) {
        const { windowMs } = RATE_LIMITS[name];
        for (const [key, state] of bucket) {
          const newest = state[state.length - 1];
          if (newest === undefined || newest <= at - windowMs) bucket.delete(key);
        }
      }
    },
  };
}
