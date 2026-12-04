/**
 * Distance-based playback volume for Proximity_Calls (Req 14.2–14.5).
 *
 * `volumeFor(d, disconnectRadius)` returns a volume percentage in [0, 100]:
 * - 100 when d ≤ 1 Tile (Req 14.2);
 * - 100 × (disconnectRadius − d) / (disconnectRadius − 1) when 1 < d < disconnectRadius (Req 14.3);
 * - 0 when d ≥ disconnectRadius (Req 14.4).
 * The curve is non-increasing in d and always inside [0, 100] (Req 14.5).
 *
 * Invalid input never throws and keeps the curve monotonic and bounded:
 * - d is NaN: returns 0 (an unknown distance plays silent rather than at full volume).
 * - d is negative: treated like any d ≤ 1, so returns 100.
 * - disconnectRadius is NaN or ≤ 1: there is no fade band, so the curve is a step:
 *   100 when d ≤ 1, otherwise 0.
 * - d is +Infinity: returns 0.
 *
 * Private_Area_Call participants always play at 100% (Req 14.7); callers handle
 * that case and do not call this function for them.
 */

/** Distance in Tiles at or below which remote audio plays at full volume. */
export const FULL_VOLUME_DISTANCE = 1;

export function volumeFor(d: number, disconnectRadius: number): number {
  if (Number.isNaN(d)) return 0;
  if (d <= FULL_VOLUME_DISTANCE) return 100;
  if (!(disconnectRadius > FULL_VOLUME_DISTANCE)) return 0;
  if (d >= disconnectRadius) return 0;
  const v = (100 * (disconnectRadius - d)) / (disconnectRadius - FULL_VOLUME_DISTANCE);
  return Math.min(100, Math.max(0, v));
}
