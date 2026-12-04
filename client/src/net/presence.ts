/**
 * The client's table of applied Presence updates (Req 11.5, 11.9). Pure: no Colyseus,
 * Phaser, or DOM. `SpaceConnection` feeds it the Presences read from each state patch.
 */
import type { CardinalDirection, Status } from '@hollowmere/shared';

/** One User's Presence as the client reads it from the World_Server state. */
export interface PresenceUpdate {
  userId: string;
  col: number;
  row: number;
  direction: CardinalDirection;
  status: Status;
  inPrivateAreaId: string;
  name: string;
  avatarConfig: string;
  /** The World_Server's room-wide sequence number at this Presence's latest change. */
  seq: number;
}

/** The latest applied Presence per User id. */
export type PresenceTable = ReadonlyMap<string, PresenceUpdate>;

export interface PresenceApplyResult {
  table: PresenceTable;
  /** True when `update` replaced (or added) the User's entry. */
  applied: boolean;
  /** True when the User had no entry before (a newly seen Avatar). */
  added: boolean;
}

/**
 * Applies `update` when its `seq` is greater than the User's latest applied `seq`, or
 * when the User has no entry yet. An older update is discarded and the most recent
 * applied Presence is kept (Req 11.9); an update with the same `seq` carries nothing
 * new and is not applied again. The input table is never modified.
 */
export function applyPresenceUpdate(
  table: PresenceTable,
  update: PresenceUpdate,
): PresenceApplyResult {
  const latest = table.get(update.userId);
  if (latest !== undefined && update.seq <= latest.seq) {
    return { table, applied: false, added: false };
  }
  const next = new Map(table);
  next.set(update.userId, { ...update });
  return { table: next, applied: true, added: latest === undefined };
}

/** Removes a User's entry, for example when the World_Server removes the Presence. */
export function removePresence(table: PresenceTable, userId: string): PresenceTable {
  if (!table.has(userId)) return table;
  const next = new Map(table);
  next.delete(userId);
  return next;
}
