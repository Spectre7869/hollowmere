/**
 * Proximity geometry and the media subscription decision (Req 13, 18.2, 18.6, 18.7, 18.9).
 *
 * `computeSubscriptions` is the pure core of the Media_Service: given the
 * authoritative Presences of one Space, it returns the set of User pairs that
 * should hear and see each other. The Media_Service diffs this set against the
 * current LiveKit state and applies the changes.
 */
import { privateAreaIdAt, type GameMap, type Tile } from './map';
import type { Status } from './validation';

/** The authoritative Presence fields the subscription decision uses (Req 13.6). */
export interface Presence {
  userId: string;
  col: number;
  row: number;
  status: Status;
  /**
   * Id of the Private_Area the User is in. `''` or `null` means none. When
   * omitted, the Private_Area is looked up from the Map at the User's Tile.
   */
  inPrivateAreaId?: string | null;
  /** Map the User is on. Users on different Maps never connect. Omitted means the given Map. */
  mapId?: string;
}

export interface ProximityConfig {
  proximityRadius: number;
  disconnectRadius: number;
}

/** Proximity_Radius 3.5 Tiles; Disconnect_Radius = Proximity_Radius + 1 Tile (Req 13.1, 13.2). */
export const DEFAULT_PROXIMITY_CONFIG: Readonly<ProximityConfig> = Object.freeze({
  proximityRadius: 3.5,
  disconnectRadius: 4.5,
});

/** Canonical, symmetric pair id: `"min(userA,userB)|max(userA,userB)"`. */
export type PairKey = string;

/** Builds the canonical PairKey for two User ids, independent of argument order. */
export function pairKey(a: string, b: string): PairKey {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Center of a Tile in tile units. */
export function tileCenter(t: Tile): { x: number; y: number } {
  return { x: t.col + 0.5, y: t.row + 0.5 };
}

/** Straight-line distance between two Avatar centers, in Tiles. */
export function dist(a: Presence, b: Presence): number {
  const ca = tileCenter(a);
  const cb = tileCenter(b);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y);
}

function privateAreaOf(map: GameMap, p: Presence): string | null {
  if (p.inPrivateAreaId === undefined) return privateAreaIdAt(map, p);
  return p.inPrivateAreaId === null || p.inPrivateAreaId === '' ? null : p.inPrivateAreaId;
}

/**
 * Returns the set of pairs that should have a media subscription in both directions.
 *
 * A pair is subscribed when both Users are on the same Map, neither has Do Not
 * Disturb Status (Req 13.4, 13.5, 18.7), and either:
 * - both are inside the same Private_Area, at any distance (Req 18.2, 18.9); or
 * - both are outside every Private_Area and their distance is at most
 *   Proximity_Radius (Req 13.1, 13.8), or at most Disconnect_Radius while the
 *   pair is already in `previous` (hysteresis, Req 13.2, 13.3).
 *
 * A User inside a Private_Area is never paired with a User outside it (Req 13.7, 18.3, 18.6).
 * Each pair is decided on its own, so a shared third User never links two Users (Req 13.9).
 * The result's iteration order is sorted by PairKey.
 */
export function computeSubscriptions(
  presences: Presence[],
  map: GameMap,
  cfg: ProximityConfig,
  previous: Set<PairKey>,
): Set<PairKey> {
  const eligible = presences
    .filter((p) => p.status !== 'dnd')
    .map((p) => ({ p, area: privateAreaOf(map, p) }));

  const keys: PairKey[] = [];
  for (let i = 0; i < eligible.length; i++) {
    const a = eligible[i]!;
    for (let j = i + 1; j < eligible.length; j++) {
      const b = eligible[j]!;
      if (a.p.userId === b.p.userId) continue;
      if (a.p.mapId !== b.p.mapId) continue;
      if (a.area !== b.area) continue;

      const key = pairKey(a.p.userId, b.p.userId);
      if (a.area !== null) {
        keys.push(key);
        continue;
      }
      const d = dist(a.p, b.p);
      if (d <= cfg.proximityRadius || (d <= cfg.disconnectRadius && previous.has(key))) {
        keys.push(key);
      }
    }
  }
  keys.sort();
  return new Set(keys);
}
