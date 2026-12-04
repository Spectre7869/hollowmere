/**
 * Remote video resolution scheduler (Req 32.5–32.8), pure with explicit timestamps. The
 * media controller feeds it the connected-peer count and each request's outcome; it says
 * when to request a resolution change. `applied` moves only on success, so a failed change
 * keeps the current resolution (Req 32.7).
 */
import { resolutionRetryDelayMs, videoQualityTarget, type VideoQuality } from '@hollowmere/shared';

export interface VideoQualityState {
  /** The resolution in use. */
  applied: VideoQuality;
  /** The change being requested now, or null. */
  inFlight: VideoQuality | null;
  /** Failed requests in a row for the current change. */
  failures: number;
  /** Earliest time of the next retry, or null before the first failure. */
  retryAt: number | null;
}

/** Kinds of remote video. Screen_Share video is never reduced (Req 52.9). */
export type RemoteVideoSource = 'camera' | 'screen';

/** The 320×180 reduction (and its restore) applies to camera video only (Req 32.5, 52.9). */
export const videoLimitApplies = (source: RemoteVideoSource): boolean => source === 'camera';

/**
 * The connected-User count for Req 32.5–32.8: each connected remote User once, however
 * many tracks it sends. A Screen_Share adds no User (Req 52.9).
 */
export function connectedUserCount(
  peers: Iterable<{ userId: string; connected: boolean }>,
): number {
  const users = new Set<string>();
  for (const peer of peers) if (peer.connected) users.add(peer.userId);
  return users.size;
}

export const INITIAL_VIDEO_QUALITY: VideoQualityState = {
  applied: 'full',
  inFlight: null,
  failures: 0,
  retryAt: null,
};

export interface VideoQualityStep {
  state: VideoQualityState;
  /** Request this resolution now, or null. */
  request: VideoQuality | null;
}

/**
 * Re-evaluates the target for `count`. A change is requested at once when needed, or on
 * the retry schedule after failures. The target is re-checked on every call, so a retry
 * stops as soon as the count no longer calls for the change (Req 32.7).
 */
export function stepVideoQuality(
  state: VideoQualityState,
  count: number,
  now: number,
): VideoQualityStep {
  const target = videoQualityTarget(count, state.applied === 'reduced');
  if (target === state.applied) {
    const idle = state.failures === 0 && state.retryAt === null;
    return { state: idle ? state : { ...state, failures: 0, retryAt: null }, request: null };
  }
  if (state.inFlight !== null) return { state, request: null };
  if (state.retryAt !== null && now < state.retryAt) return { state, request: null };
  return { state: { ...state, inFlight: target }, request: target };
}

/** Records the outcome of the request for `target`. */
export function videoQualityResult(
  state: VideoQualityState,
  target: VideoQuality,
  ok: boolean,
  now: number,
): VideoQualityState {
  if (state.inFlight !== target) return state;
  if (ok) return { applied: target, inFlight: null, failures: 0, retryAt: null };
  const failures = state.failures + 1;
  return {
    ...state,
    inFlight: null,
    failures,
    retryAt: now + resolutionRetryDelayMs(failures),
  };
}
