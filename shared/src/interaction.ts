/**
 * Interactive-object selection (Req 23.2, 23.3, 23.8). Pure rules shared by the
 * Interaction_System and its tests.
 *
 * - Candidates: objects with at least one occupied Tile within Chebyshev distance 1 of the
 *   Avatar's Tile (the Avatar's Tile and its 8 neighbors, diagonals included).
 * - Choice: the smallest distance from the Avatar's center to the object's center. Ties go
 *   to an object whose center lies in the 90° (±45°) zone around the facing direction,
 *   measured from the Avatar's center (the ±45° boundary rays count as inside; an object
 *   centered exactly on the Avatar's center has no direction and is never inside), and
 *   after that to the object listed first in the Map_File.
 *
 * Centers are in Tile units: the Avatar's center is (col + 0.5, row + 0.5) and an object's
 * is (col + w / 2, row + h / 2). Every coordinate is a multiple of 0.5, so the squared
 * distances compared here are exact in floating point and ties are real ties.
 */
import type { CardinalDirection } from './input';
import type { MapObject, Tile } from './map';

/** What the "Press X" hint and the strengthened highlight show; both always agree. */
export interface InteractionView {
  hintObjectId: string | null;
  highlightedObjectId: string | null;
}

/** Chebyshev distance in Tiles from `t` to the nearest Tile `o` occupies (0 when inside). */
export function chebyshevToObject(t: Tile, o: MapObject): number {
  const dx = Math.max(o.col - t.col, 0, t.col - (o.col + o.w - 1));
  const dy = Math.max(o.row - t.row, 0, t.row - (o.row + o.h - 1));
  return Math.max(dx, dy);
}

/** Object center minus Avatar center, in Tile units. */
function offsetToCenter(avatar: Tile, o: MapObject): { dx: number; dy: number } {
  return { dx: o.col + o.w / 2 - (avatar.col + 0.5), dy: o.row + o.h / 2 - (avatar.row + 0.5) };
}

/**
 * True when the vector (`dx`, `dy`) (screen axes: +y is south) lies within ±45° of
 * `facing`, boundaries included. The zero vector has no direction and is never inside.
 */
export function inFacingZone(dx: number, dy: number, facing: CardinalDirection): boolean {
  if (dx === 0 && dy === 0) return false;
  switch (facing) {
    case 'north':
      return -dy >= Math.abs(dx);
    case 'south':
      return dy >= Math.abs(dx);
    case 'west':
      return -dx >= Math.abs(dy);
    case 'east':
      return dx >= Math.abs(dy);
  }
}

/**
 * The Interactive_Object pressing X opens for an Avatar on `avatar` facing `facing`, or
 * null when no object is within 1 Tile. `objects` must be in Map_File order.
 */
export function nearestInteractive(
  avatar: Tile,
  facing: CardinalDirection,
  objects: readonly MapObject[],
): MapObject | null {
  let best: MapObject | null = null;
  let bestDist = Infinity;
  let bestFacing = false;
  for (const o of objects) {
    if (chebyshevToObject(avatar, o) > 1) continue;
    const { dx, dy } = offsetToCenter(avatar, o);
    const d = dx * dx + dy * dy;
    const facingIt = inFacingZone(dx, dy, facing);
    // Strictly better only, so an earlier object in Map_File order wins a full tie.
    if (d < bestDist || (d === bestDist && facingIt && !bestFacing)) {
      best = o;
      bestDist = d;
      bestFacing = facingIt;
    }
  }
  return best;
}

/**
 * The single source for the "Press X" hint and the strengthened highlight: both mark the
 * object `nearestInteractive` chooses, or nothing when it chooses none.
 */
export function interactionView(
  avatar: Tile,
  facing: CardinalDirection,
  objects: readonly MapObject[],
): InteractionView {
  const id = nearestInteractive(avatar, facing, objects)?.id ?? null;
  return { hintObjectId: id, highlightedObjectId: id };
}
