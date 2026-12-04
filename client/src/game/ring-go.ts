/**
 * Ring "Go" (Req 46.6–46.9). Pure and independent of Phaser: the scene calls `chooseRingGoal`
 * once when Go is pressed and feeds the goal to the Movement_Controller as one click-to-move
 * route. Nothing follows the ringer afterward, and a movement key cancels the route the same
 * way it cancels any click-to-move route (Req 9.6).
 *
 * The candidates are the four 4-directionally adjacent Tiles of the ringer (no diagonals,
 * Req 46.6). When the ringer stands inside a Private_Area, only candidates inside that same
 * Private_Area count, because a Ring is the ringer's invitation into the room (Req 46.7).
 * The candidate with the shortest Pathfinder route wins; ties go to the first candidate in
 * row-major order (north, west, east, south), so the choice is deterministic.
 */
import { findPath, isWalkable, privateAreaIdAt, type GameMap, type Tile } from '@hollowmere/shared';

export type RingGoFailure = 'gone' | 'no-route';

export type RingGoOutcome =
  /** Walk to `goal`; `route` is the Pathfinder route from the local Tile (empty when already there). */
  { ok: true; goal: Tile; route: Tile[] } | { ok: false; reason: RingGoFailure };

/** The ringer's neighbors in row-major order, which is also the tie-break order. */
const NEIGHBOR_STEPS: readonly Tile[] = [
  { col: 0, row: -1 },
  { col: -1, row: 0 },
  { col: 1, row: 0 },
  { col: 0, row: 1 },
];

/**
 * Chooses where Go walks to. `ringer` is the ringer's current Tile, or null when the ringer
 * has left the Space; `from` is the Tile the local Avatar's current step ends on.
 */
export function chooseRingGoal(map: GameMap, from: Tile, ringer: Tile | null): RingGoOutcome {
  if (ringer === null) return { ok: false, reason: 'gone' };
  const room = privateAreaIdAt(map, ringer);
  let best: { goal: Tile; route: Tile[] } | null = null;
  for (const step of NEIGHBOR_STEPS) {
    const goal = { col: ringer.col + step.col, row: ringer.row + step.row };
    if (!isWalkable(map, goal)) continue;
    if (room !== null && privateAreaIdAt(map, goal) !== room) continue;
    const route = findPath(map, from, goal);
    if (route === null) continue;
    if (best === null || route.length < best.route.length) best = { goal, route };
  }
  return best === null ? { ok: false, reason: 'no-route' } : { ok: true, ...best };
}

/** The message shown when Go cannot walk to the ringer (Req 46.8); `name` is the ringer's. */
export function ringGoMessage(reason: RingGoFailure, name: string): string {
  return reason === 'gone'
    ? `Cannot find a way to ${name}: they left the Space.`
    : `Cannot find a way to ${name}.`;
}
