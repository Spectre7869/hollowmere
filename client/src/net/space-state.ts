/**
 * Reads the SpaceRoom's synchronized state (server/src/presence-schema.ts) into plain
 * `PresenceUpdate` values. The client decodes the state without the server's schema
 * classes, so every field is checked here, at the trust boundary; a Presence with a
 * missing or malformed field is skipped rather than drawn wrong.
 */
import { isValidStatus, type CardinalDirection } from '@hollowmere/shared';
import type { PresenceUpdate } from './presence';

/** The part of a decoded `MapSchema` this module uses. */
export interface PresenceMapLike {
  forEach(callback: (value: unknown, key: string) => void): void;
}

/** The decoded `SpaceState` root. */
export interface SpaceStateLike {
  presences?: PresenceMapLike;
}

const DIRECTIONS: ReadonlySet<string> = new Set(['north', 'south', 'west', 'east']);

function isDirection(value: unknown): value is CardinalDirection {
  return typeof value === 'string' && DIRECTIONS.has(value);
}

/** One decoded `PresenceSchema` as a `PresenceUpdate`, or null when a field is invalid. */
export function toPresenceUpdate(value: unknown): PresenceUpdate | null {
  if (value === null || typeof value !== 'object') return null;
  const p = value as Record<string, unknown>;
  const { userId, x, y, direction, status, inPrivateAreaId, name, avatarConfig, seq } = p;
  if (typeof userId !== 'string' || userId === '') return null;
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(seq)) {
    return null;
  }
  if (!isDirection(direction) || !isValidStatus(status)) return null;
  return {
    userId,
    col: x as number,
    row: y as number,
    direction,
    status,
    inPrivateAreaId: typeof inPrivateAreaId === 'string' ? inPrivateAreaId : '',
    name: typeof name === 'string' ? name : '',
    avatarConfig: typeof avatarConfig === 'string' ? avatarConfig : '',
    seq: seq as number,
  };
}

/** Every valid Presence in the state, keyed by User id. */
export function readPresences(state: SpaceStateLike | null | undefined): PresenceUpdate[] {
  const out: PresenceUpdate[] = [];
  state?.presences?.forEach((value, key) => {
    const update = toPresenceUpdate(value);
    // The map key is the User id; a Presence filed under another key is not trusted.
    if (update !== null && update.userId === key) out.push(update);
  });
  return out;
}
