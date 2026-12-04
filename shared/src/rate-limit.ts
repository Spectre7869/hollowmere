// Pure sliding-window rate limiter (Requirement 56). State is an immutable,
// ascending list of accepted request times in milliseconds; callers pass `now`.

export type SlidingWindow = readonly number[];

export interface RateLimit {
  readonly max: number;
  readonly windowMs: number;
}

export interface SlidingWindowResult {
  readonly allowed: boolean;
  readonly state: SlidingWindow;
  /** 0 when allowed; otherwise the time until the oldest counted request leaves the window. */
  readonly retryAfterMs: number;
}

/**
 * Accepts a request exactly when fewer than `limit.max` accepted requests lie in
 * `(now - windowMs, now]`. A request made at `now - windowMs` no longer counts.
 * A rejection returns the same `state` array that was passed in.
 */
export function slidingWindowCheck(
  state: SlidingWindow,
  now: number,
  limit: RateLimit,
): SlidingWindowResult {
  const cutoff = now - limit.windowMs;
  const live = state.filter((t) => t > cutoff);
  if (live.length < limit.max) {
    return { allowed: true, state: [...live, now], retryAfterMs: 0 };
  }
  const oldest = live[0] ?? now;
  return { allowed: false, state, retryAfterMs: Math.max(0, oldest + limit.windowMs - now) };
}

/** Every row of Requirement 56.1 as a named bucket. */
export const RATE_LIMITS = {
  waveTarget: { max: 1, windowMs: 10_000 },
  waveAll: { max: 10, windowMs: 60_000 },
  knockArea: { max: 1, windowMs: 10_000 },
  knockAll: { max: 6, windowMs: 60_000 },
  ringTarget: { max: 1, windowMs: 30_000 },
  ringAll: { max: 6, windowMs: 60_000 },
  /** Trick or Treat counts like a Wave (Req 59.7). */
  trickTarget: { max: 1, windowMs: 10_000 },
  trickAll: { max: 10, windowMs: 60_000 },
  reaction: { max: 6, windowMs: 3_000 },
  chatReaction: { max: 10, windowMs: 5_000 },
  channelCreate: { max: 3, windowMs: 600_000 },
  desk: { max: 10, windowMs: 60_000 },
  admin: { max: 20, windowMs: 60_000 },
  upload: { max: 10, windowMs: 60_000 },
  /** Thread replies and Topic_Channel messages share the chat limit of Requirement 19. */
  chat: { max: 5, windowMs: 2_000 },
} as const satisfies Record<string, RateLimit>;

export type RateLimitName = keyof typeof RATE_LIMITS;
