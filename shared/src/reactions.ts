/**
 * Reactions (Req 47, 49): the six pixel icons, the per-message reaction set
 * for stored Chat_Messages, and the float curve for World reactions.
 *
 * Reactions are written with an explicit `on` flag instead of a toggle, so a
 * duplicated or retried request cannot flip the state (Property 68).
 */
import type { ReactionIcon } from './protocol';

/** The six Reactions in their fixed display order (Req 47.1, 49.4). */
export const REACTION_ICONS: readonly ReactionIcon[] = Object.freeze([
  'heart',
  'thumbs-up',
  'laugh',
  'clap',
  'party',
  'ghost',
] as const);

/** One stored reaction record on a message: a User holds one icon. */
export interface ReactionRecord {
  readonly userId: string;
  readonly icon: ReactionIcon;
}

/**
 * The reactions on one message. Holds at most one record per (userId, icon)
 * (Req 49.2); functions here never mutate it.
 */
export type ReactionSet = readonly ReactionRecord[];

/** One summary entry: an icon and the Users who hold it. */
export interface ReactionSummaryEntry {
  icon: ReactionIcon;
  userIds: string[];
}

/**
 * Set (`on = true`) or clear (`on = false`) `userId`'s `icon` on `set`.
 * Returns `set` itself when the request repeats the current state (Req 49.1),
 * appends a new record when setting, and removes only the matching record when
 * clearing, so records of other Users and other icons never change.
 */
export function setReaction(
  set: ReactionSet,
  userId: string,
  icon: ReactionIcon,
  on: boolean,
): ReactionSet {
  const has = set.some((r) => r.userId === userId && r.icon === icon);
  if (on === has) return set;
  if (on) return [...set, { userId, icon }];
  return set.filter((r) => !(r.userId === userId && r.icon === icon));
}

/**
 * The reaction summary of `set`: one entry per icon that at least one User
 * holds, in the order of `REACTION_ICONS`, with distinct User ids sorted.
 */
export function summarizeReactions(set: ReactionSet): ReactionSummaryEntry[] {
  const out: ReactionSummaryEntry[] = [];
  for (const icon of REACTION_ICONS) {
    const users = new Set<string>();
    for (const r of set) if (r.icon === icon) users.add(r.userId);
    if (users.size > 0) out.push({ icon, userIds: [...users].sort() });
  }
  return out;
}

/** Duration of a World reaction's float, in milliseconds (Req 47.4). */
export const REACTION_FLOAT_MS = 2000;
/** How far a World reaction rises, in world pixels (Req 47.4). */
export const REACTION_FLOAT_RISE = 24;

/**
 * The offset and opacity of a World reaction `tMs` after it appeared
 * (Property 67). `dy` is the upward offset in world pixels: it rises linearly
 * to 24 over 2 s, or stays 0 under Lights_On_Mode (Req 47.7). `alpha` falls
 * linearly from 1 to 0 over 2 s in both modes. Times below 0 (or NaN) count as
 * 0 and times above 2000 count as 2000.
 */
export function reactionFloat(tMs: number, lightsOn: boolean): { dy: number; alpha: number } {
  const t = Number.isNaN(tMs) ? 0 : Math.min(Math.max(tMs, 0), REACTION_FLOAT_MS);
  const p = t / REACTION_FLOAT_MS;
  return { dy: lightsOn ? 0 : REACTION_FLOAT_RISE * p, alpha: 1 - p };
}
