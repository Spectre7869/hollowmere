/**
 * Remote video quality hysteresis (Req 32.5–32.8). Pure: the client media controller calls
 * `videoQualityTarget` on every change in the connected-peer count.
 */

export type VideoQuality = 'reduced' | 'full';

/** Remote video is requested at no more than this size while reduced (Req 32.5). */
export const REDUCED_VIDEO_MAX = { width: 320, height: 180 } as const;

/** Reduce at this many connected Users or more (Req 32.5). */
export const VIDEO_REDUCE_AT = 9;
/** Restore at this many connected Users or fewer (Req 32.6). */
export const VIDEO_RESTORE_AT = 6;

/** Retry delays after a failed resolution change: 1 s, 2 s, 4 s (Req 32.7). */
export const RESOLUTION_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;
/** After those, retry every 15 s with no cap (Req 32.7). */
export const RESOLUTION_RETRY_STEADY_MS = 15000;

/**
 * The quality the connected-peer `count` calls for: 'reduced' at 9 or more, 'full' at 6 or
 * fewer, and the current state at 7 or 8 (Req 32.5, 32.6, 32.8).
 */
export function videoQualityTarget(count: number, currentlyReduced: boolean): VideoQuality {
  if (count >= VIDEO_REDUCE_AT) return 'reduced';
  if (count <= VIDEO_RESTORE_AT) return 'full';
  return currentlyReduced ? 'reduced' : 'full';
}

/** Delay before retry number `failures` (1-based: 1 → 1 s, 2 → 2 s, 3 → 4 s, then 15 s). */
export function resolutionRetryDelayMs(failures: number): number {
  const index = Math.max(1, Math.floor(failures)) - 1;
  return RESOLUTION_RETRY_DELAYS_MS[index] ?? RESOLUTION_RETRY_STEADY_MS;
}
