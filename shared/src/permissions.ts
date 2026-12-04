import { err, ok, type Result } from './result';

/** Space_Member Role (Req 2.3). Mirrors the Prisma `Role` enum. */
export type SpaceRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';

export const ROLE_RANK: Record<SpaceRole, number> = { OWNER: 3, ADMIN: 2, MEMBER: 1, GUEST: 0 };

export type Permission =
  | 'chat.send'
  | 'chat.react'
  | 'chat.deleteOwn'
  | 'world.interact'
  | 'media.publish'
  | 'channel.join'
  | 'channel.create'
  | 'attachment.upload'
  | 'desk.claim'
  | 'screen.share'
  | 'channel.archive'
  | 'message.deleteAny'
  | 'desk.assign'
  | 'members.view'
  | 'members.moderate'
  | 'space.settings';

/** The permission table of requirements.md (Req 35). */
export const PERMISSION_MIN_ROLE: Record<Permission, SpaceRole> = {
  'chat.send': 'GUEST',
  'chat.react': 'GUEST',
  'chat.deleteOwn': 'GUEST',
  'world.interact': 'GUEST',
  'media.publish': 'GUEST',
  'channel.join': 'GUEST',
  'channel.create': 'MEMBER',
  'attachment.upload': 'MEMBER',
  'desk.claim': 'MEMBER',
  'screen.share': 'MEMBER',
  'channel.archive': 'ADMIN',
  'message.deleteAny': 'ADMIN',
  'desk.assign': 'ADMIN',
  'members.view': 'ADMIN',
  'members.moderate': 'ADMIN',
  'space.settings': 'ADMIN',
};

/** The single denial message for every permission failure (Req 35.4, 35.6). */
export const FORBIDDEN_MESSAGE = 'You do not have permission to do that.';

/** Error field used by every denial, so a denial never depends on the target. */
const FORBIDDEN_FIELD = 'permission';

export function hasPermission(role: SpaceRole, p: Permission): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[PERMISSION_MIN_ROLE[p]];
}

export function canCreateChannel(role: SpaceRole): boolean {
  return hasPermission(role, 'channel.create');
}

/** Assigning needs `desk.assign` and an assignee who can hold a claim (`desk.claim`). */
export function canAssignDesk(actor: SpaceRole, assignee: SpaceRole | null): boolean {
  return (
    assignee !== null &&
    hasPermission(actor, 'desk.assign') &&
    hasPermission(assignee, 'desk.claim')
  );
}

export function canKick(actor: SpaceRole, target: SpaceRole): boolean {
  return hasPermission(actor, 'members.moderate') && ROLE_RANK[target] < ROLE_RANK[actor];
}

export function canBan(actor: SpaceRole, target: SpaceRole): boolean {
  return canKick(actor, target);
}

export function canUnban(actor: SpaceRole, target: SpaceRole): boolean {
  return canKick(actor, target);
}

/**
 * Owner: any target except the Owner, any new Role except Owner.
 * Admin: Member or Guest targets, Member or Guest new Roles. Everyone else: no.
 */
export function canChangeRole(actor: SpaceRole, target: SpaceRole, newRole: SpaceRole): boolean {
  if (!hasPermission(actor, 'members.moderate')) return false;
  if (actor === 'OWNER') return target !== 'OWNER' && newRole !== 'OWNER';
  if (actor === 'ADMIN') {
    return (
      (target === 'MEMBER' || target === 'GUEST') && (newRole === 'MEMBER' || newRole === 'GUEST')
    );
  }
  return false;
}

export interface RoleActor {
  userId: string;
  role: SpaceRole;
}

export type TargetedAction = 'role' | 'kick' | 'ban' | 'unban';

/**
 * Adds the identity check (no self-targeting) to the rank rules. Every failure
 * returns the same error, so a denial does not reveal the target or its Role.
 * A `'role'` request without `newRole` is denied.
 */
export function authorizeTargeted(
  kind: TargetedAction,
  actor: RoleActor,
  target: RoleActor,
  newRole?: SpaceRole,
): Result<void> {
  const denied = err<void>(FORBIDDEN_FIELD, FORBIDDEN_MESSAGE);
  if (actor.userId === target.userId) return denied;
  let allowed: boolean;
  switch (kind) {
    case 'role':
      allowed = newRole !== undefined && canChangeRole(actor.role, target.role, newRole);
      break;
    case 'kick':
      allowed = canKick(actor.role, target.role);
      break;
    case 'ban':
      allowed = canBan(actor.role, target.role);
      break;
    case 'unban':
      allowed = canUnban(actor.role, target.role);
      break;
    default:
      allowed = false;
  }
  return allowed ? ok(undefined) : denied;
}

export interface Roster {
  members: ReadonlyMap<string, SpaceRole>;
}

/**
 * Applies one Role-change request to a roster. A denied request (including an
 * unknown actor or target) returns the forbidden error and leaves the roster alone.
 */
export function applyRoleChange(
  r: Roster,
  actorId: string,
  targetId: string,
  newRole: SpaceRole,
): Result<Roster> {
  const actorRole = r.members.get(actorId);
  const targetRole = r.members.get(targetId);
  if (actorRole === undefined || targetRole === undefined) {
    return err(FORBIDDEN_FIELD, FORBIDDEN_MESSAGE);
  }
  const check = authorizeTargeted(
    'role',
    { userId: actorId, role: actorRole },
    { userId: targetId, role: targetRole },
    newRole,
  );
  if (!check.ok) return err(check.error.field, check.error.message);
  const members = new Map(r.members);
  members.set(targetId, newRole);
  return ok({ members });
}
