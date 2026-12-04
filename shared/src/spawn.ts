/**
 * Spawn placement (Req 5.1–5.3).
 *
 * The World_Server calls `chooseSpawnTile` when a User enters a Space:
 * - a saved last position that is in bounds and not a Collision_Tile is used as is (Req 5.2);
 * - otherwise (no saved position, or one that is out of bounds or a Collision_Tile)
 *   the saved position is ignored for this arrival and a walkable Tile inside the
 *   Pumpkin Patch Spawn_Area is picked uniformly at random (Req 5.1, 5.3).
 *
 * Failure behavior: if the Map has no `spawn` Area, or its Spawn_Area holds no
 * walkable Tile, the function returns an error Result (field `areas`) instead of
 * throwing. A valid Map never hits this case (Req 6.5, 6.8), so callers should
 * treat it as a broken Map.
 */
import { inBounds, isWalkable, type Area, type GameMap, type Tile } from './map';
import { err, ok, type Result } from './result';

/** Name of the Spawn_Area in the Hollowmere Office Template. */
export const SPAWN_AREA_NAME = 'Pumpkin Patch';

/**
 * Injected randomness. `next()` returns a float in [0, 1). The Asset_Generator's
 * seeded `Rng` satisfies this shape, and the server can pass `{ next: Math.random }`.
 */
export interface RandomSource {
  next(): number;
}

/**
 * The Spawn_Area: the `spawn` Area named Pumpkin Patch when present,
 * otherwise the first `spawn` Area, or null when the Map has none.
 */
export function findSpawnArea(map: GameMap): Area | null {
  const spawns = map.areas.filter((a) => a.type === 'spawn');
  return spawns.find((a) => a.name === SPAWN_AREA_NAME) ?? spawns[0] ?? null;
}

/** Walkable Tiles inside the Area rectangle, in row-major order. */
export function walkableTilesIn(map: GameMap, area: Area): Tile[] {
  const out: Tile[] = [];
  for (let row = area.row; row < area.row + area.h; row++) {
    for (let col = area.col; col < area.col + area.w; col++) {
      const t = { col, row };
      if (isWalkable(map, t)) out.push(t);
    }
  }
  return out;
}

/** Chooses the Tile an arriving Avatar is placed on (Req 5.1–5.3). */
export function chooseSpawnTile(
  map: GameMap,
  savedPosition: Tile | null | undefined,
  rng: RandomSource,
): Result<Tile> {
  if (savedPosition != null && inBounds(map, savedPosition) && isWalkable(map, savedPosition)) {
    return ok({ col: savedPosition.col, row: savedPosition.row });
  }

  const area = findSpawnArea(map);
  if (area === null) return err('areas', 'Map has no spawn Area');

  const candidates = walkableTilesIn(map, area);
  if (candidates.length === 0) {
    return err('areas', `Spawn_Area ${area.name} has no walkable Tile`);
  }

  // Clamp so an out-of-contract rng value (1, negative, NaN) still yields a valid index.
  const r = rng.next();
  const raw = Number.isFinite(r) ? Math.floor(r * candidates.length) : 0;
  const index = Math.min(candidates.length - 1, Math.max(0, raw));
  const chosen = candidates[index] as Tile;
  return ok({ col: chosen.col, row: chosen.row });
}
