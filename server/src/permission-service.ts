/**
 * The Permission_Service (Req 35). Every decision loads the Space_Member record from the
 * store and ignores any Role, User id, or permission claim the client sent.
 *
 * - A missing or banned actor gets the "Access denied" result (field `access`), whatever
 *   the request is (Req 35.3).
 * - A member who lacks the Permission, or breaks a rank rule, gets the single
 *   `FORBIDDEN_MESSAGE` result (field `permission`). For targeted actions the result is
 *   identical for every target, including a target that does not exist (Req 35.6).
 */
import {
  authorizeTargeted as authorizeTargetedRule,
  err,
  FORBIDDEN_MESSAGE,
  hasPermission,
  ok,
  type Permission,
  type Result,
  type SpaceRole,
  type TargetedAction,
} from '@hollowmere/shared';
import { ACCESS_DENIED_MESSAGE } from './session-service';
import type { MemberRecord, SpaceStore } from './space-store';

/** Error field of every "Access denied" result. */
export const ACCESS_FIELD = 'access';
/** Error field of every permission denial. */
export const PERMISSION_FIELD = 'permission';

export interface TargetedGrant {
  actor: MemberRecord;
  target: MemberRecord;
}

export interface PermissionService {
  /** The actor's Space_Member record when it is not banned and its Role holds `permission`. */
  authorize(spaceId: string, userId: string, permission: Permission): Promise<Result<MemberRecord>>;
  /**
   * Role-change, kick, ban, or unban rules over the stored records of both Users. The
   * target may be banned (unban needs it). A missing target is denied like any other.
   */
  authorizeTargeted(
    kind: TargetedAction,
    spaceId: string,
    actorId: string,
    targetId: string,
    newRole?: SpaceRole,
  ): Promise<Result<TargetedGrant>>;
}

const accessDenied = <T>(): Result<T> => err(ACCESS_FIELD, ACCESS_DENIED_MESSAGE);
const forbidden = <T>(): Result<T> => err(PERMISSION_FIELD, FORBIDDEN_MESSAGE);

export function createPermissionService(
  members: Pick<SpaceStore, 'findMember'>,
): PermissionService {
  return {
    async authorize(spaceId, userId, permission) {
      const member = await members.findMember(spaceId, userId);
      if (member === null || member.banned) return accessDenied();
      return hasPermission(member.role, permission) ? ok(member) : forbidden();
    },

    async authorizeTargeted(kind, spaceId, actorId, targetId, newRole) {
      const actor = await members.findMember(spaceId, actorId);
      if (actor === null || actor.banned) return accessDenied();
      const target = await members.findMember(spaceId, targetId);
      if (target === null) return forbidden();
      const check = authorizeTargetedRule(
        kind,
        { userId: actor.userId, role: actor.role },
        { userId: target.userId, role: target.role },
        newRole,
      );
      if (!check.ok) return forbidden();
      return ok({ actor, target });
    },
  };
}
