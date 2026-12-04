/**
 * Pure helpers for the Members panel: row order and names (Req 36.4) and the confirm step
 * for Kick and Ban (a click asks, a second click on the confirm button acts).
 */
import { ROLE_RANK, type MemberListItem, type SpaceRole } from '@hollowmere/shared';

export const UNNAMED_VISITOR = 'Unnamed visitor';

export const ROLE_LABELS: Readonly<Record<SpaceRole, string>> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  MEMBER: 'Member',
  GUEST: 'Guest',
};

/** The name shown for a member; a missing or blank display name is "Unnamed visitor". */
export function displayNameOf(member: Pick<MemberListItem, 'displayName'>): string {
  const name = member.displayName?.trim() ?? '';
  return name === '' ? UNNAMED_VISITOR : name;
}

function compareMembers(a: MemberListItem, b: MemberListItem): number {
  const byRank = ROLE_RANK[b.role] - ROLE_RANK[a.role];
  if (byRank !== 0) return byRank;
  const byName = displayNameOf(a).localeCompare(displayNameOf(b), 'en', { sensitivity: 'base' });
  if (byName !== 0) return byName;
  return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
}

export interface MemberSections {
  /** Members who are not banned: Owner first to Guest last, then by name. */
  members: MemberListItem[];
  /** Banned members, in the same order. */
  banned: MemberListItem[];
}

/** Splits the list into the main list and the Banned section, each sorted (Req 36.4). */
export function splitMembers(list: readonly MemberListItem[]): MemberSections {
  const sorted = [...list].sort(compareMembers);
  return {
    members: sorted.filter((m) => !m.banned),
    banned: sorted.filter((m) => m.banned),
  };
}

/** The two actions that need a confirm step. */
export type ConfirmKind = 'kick' | 'ban';

export interface PendingConfirm {
  userId: string;
  kind: ConfirmKind;
}

export type ConfirmEvent =
  { type: 'ask'; userId: string; kind: ConfirmKind } | { type: 'cancel' } | { type: 'done' };

/**
 * The next pending confirm. Asking replaces any other pending confirm (only one row asks at
 * a time); cancelling or finishing clears it. A request is sent only on the confirm click,
 * never on `ask`.
 */
export function nextConfirm(event: ConfirmEvent): PendingConfirm | null {
  return event.type === 'ask' ? { userId: event.userId, kind: event.kind } : null;
}

/** The question shown in the confirm step. */
export function confirmQuestion(kind: ConfirmKind, name: string): string {
  return kind === 'kick'
    ? `Kick ${name}? They leave the World now and can return through the invite link.`
    : `Ban ${name}? They leave the World now and cannot return until unbanned.`;
}
