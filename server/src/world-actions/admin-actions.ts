/**
 * Role, kick, ban, unban, rename, and invite-rotation handlers (Req 37 to 40). Each handler parses the payload,
 * counts the actor's `admin` rate bucket, calls the ModerationService (which re-checks the
 * rules against the stored records in one transaction), and only then performs the
 * returned effects: the target's `role` push, the session close, the media ejection, the
 * desk-claim removal, `members:changed` to sessions that may view the member list, and the
 * `admin:result` to the requester.
 *
 * Every failed permission check answers the single forbidden message, whatever the target
 * is or whether it exists (Req 35.6). The one exception is a kick of an authorized target
 * that has no Presence, which answers `not_found` after the permission check (Req 38.5).
 */
import {
  ADMIN_BAN_MESSAGE,
  ADMIN_KICK_MESSAGE,
  ADMIN_RENAME_MESSAGE,
  ADMIN_RESULT_MESSAGE,
  ADMIN_ROLE_MESSAGE,
  ADMIN_ROTATE_INVITE_MESSAGE,
  ADMIN_UNBAN_MESSAGE,
  hasPermission,
  MEMBERS_CHANGED_MESSAGE,
  SPACE_RENAMED_MESSAGE,
  type AdminResult,
  type Result,
  type SessionEnded,
  type SpaceRole,
} from '@hollowmere/shared';
import {
  noEffects,
  SAVE_FIELD,
  type ModerationEffects,
  type ModerationService,
} from '../moderation-service';
import { absoluteInviteLink, SPACE_NOT_FOUND_MESSAGE } from '../space-service';
import {
  denied,
  deniedForbidden,
  idField,
  oneOfField,
  type FieldParser,
  type FieldSpec,
  parseOrDeny,
  rateLimited,
  type WorldActionFactory,
  type WorldContext,
} from './context';

/** Message of a kick whose target has no Presence (Req 38.5). */
export const NOT_IN_WORLD_MESSAGE = 'That person is not in the World.';

const ROLES: readonly SpaceRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];

/** Error field of a Space name that breaks the rule (from `validateSpaceName`). */
const NAME_FIELD = 'name';
/** Error field of a Space that no longer exists (reached only after the permission check). */
const SPACE_FIELD = 'space';

/** Any string; the length rule is applied by `validateSpaceName` after the permission check. */
const stringField: FieldParser<string> = (value) => (typeof value === 'string' ? value : undefined);

export interface AdminActionDeps {
  moderation: Pick<
    ModerationService,
    'changeRole' | 'kick' | 'ban' | 'unban' | 'renameSpace' | 'rotateInvite'
  >;
  /**
   * The configured origins an absolute Invite_Link is built from (public origin first, then
   * the first allowed origin). The settings route uses the same `absoluteInviteLink`.
   */
  origins: { publicOrigin?: string | null; allowedOrigins?: readonly string[] };
  /** Ends every session of the User, removes its Presence; true when it had one. */
  disconnectUser(userId: string, reason: SessionEnded['reason']): Promise<boolean>;
  /** Media_Service calls; omitted means no media. */
  media?: { eject(userId: string): void; admit(userId: string): void };
  /** Patches `SpaceState.desks` after a claim was removed; a hook for the desk tasks. */
  removeDeskClaim?: (userId: string) => void;
}

export function createAdminActions(deps: AdminActionDeps): WorldActionFactory {
  return (ctx) => {
    /**
     * Replies to a failed action. Only a failed save, a name that breaks the rule, or a
     * vanished Space reach the requester with detail; every other failure is the uniform
     * forbidden denial, whatever the cause (Req 35.6).
     */
    const fail = (sessionId: string, action: string, error: { field: string; message: string }) => {
      if (error.field === SAVE_FIELD || error.field === NAME_FIELD) {
        denied(ctx, sessionId, action, 'invalid', error.message, { field: error.field });
      } else if (error.field === SPACE_FIELD) {
        denied(ctx, sessionId, action, 'not_found', SPACE_NOT_FOUND_MESSAGE);
      } else {
        deniedForbidden(ctx, sessionId, action);
      }
    };

    const finish = async (
      sessionId: string,
      action: string,
      result: Result<ModerationEffects>,
    ): Promise<void> => {
      if (!result.ok) {
        fail(sessionId, action, result.error);
        return;
      }
      await perform(ctx, deps, result.value);
      const reply: AdminResult = { action, ok: true };
      ctx.send(sessionId, ADMIN_RESULT_MESSAGE, reply);
    };

    /** Payload, actor, and rate checks shared by the four handlers. */
    const gate = (sessionId: string, action: string, message: unknown, withRole: boolean) => {
      const actor = ctx.actor(sessionId);
      if (actor === null) return null;
      const spec: FieldSpec = withRole
        ? { userId: idField, role: oneOfField(ROLES) }
        : { userId: idField };
      const parsed = parseOrDeny(ctx, sessionId, action, message, spec);
      if (parsed === null) return null;
      if (rateLimited(ctx, sessionId, action, actor.userId, 'admin')) return null;
      return { actor, parsed: parsed as unknown as { userId: string; role?: SpaceRole } };
    };

    return {
      [ADMIN_ROLE_MESSAGE]: async (sessionId, message) => {
        const checked = gate(sessionId, ADMIN_ROLE_MESSAGE, message, true);
        if (checked === null || checked.parsed.role === undefined) return;
        const { actor, parsed } = checked;
        const result = await deps.moderation.changeRole(
          ctx.spaceId,
          actor.userId,
          parsed.userId,
          parsed.role as SpaceRole,
        );
        await finish(sessionId, ADMIN_ROLE_MESSAGE, result);
      },

      [ADMIN_KICK_MESSAGE]: async (sessionId, message) => {
        const checked = gate(sessionId, ADMIN_KICK_MESSAGE, message, false);
        if (checked === null) return;
        const { actor, parsed } = checked;
        // Permission first, so a denial never depends on whether the target is online.
        const grant = await ctx.permissions.authorizeTargeted(
          'kick',
          ctx.spaceId,
          actor.userId,
          parsed.userId,
        );
        if (!grant.ok) {
          deniedForbidden(ctx, sessionId, ADMIN_KICK_MESSAGE);
          return;
        }
        if (ctx.presenceOf(parsed.userId) === undefined) {
          denied(ctx, sessionId, ADMIN_KICK_MESSAGE, 'not_found', NOT_IN_WORLD_MESSAGE);
          return;
        }
        await finish(
          sessionId,
          ADMIN_KICK_MESSAGE,
          await deps.moderation.kick(ctx.spaceId, actor.userId, parsed.userId),
        );
      },

      [ADMIN_BAN_MESSAGE]: async (sessionId, message) => {
        const checked = gate(sessionId, ADMIN_BAN_MESSAGE, message, false);
        if (checked === null) return;
        const { actor, parsed } = checked;
        await finish(
          sessionId,
          ADMIN_BAN_MESSAGE,
          await deps.moderation.ban(ctx.spaceId, actor.userId, parsed.userId),
        );
      },

      [ADMIN_UNBAN_MESSAGE]: async (sessionId, message) => {
        const checked = gate(sessionId, ADMIN_UNBAN_MESSAGE, message, false);
        if (checked === null) return;
        const { actor, parsed } = checked;
        const result = await deps.moderation.unban(ctx.spaceId, actor.userId, parsed.userId);
        // An unbanned member may join and use media again (Req 39.5).
        if (result.ok && result.value.membersChanged) deps.media?.admit(parsed.userId);
        await finish(sessionId, ADMIN_UNBAN_MESSAGE, result);
      },

      [ADMIN_RENAME_MESSAGE]: async (sessionId, message) => {
        const actor = ctx.actor(sessionId);
        if (actor === null) return;
        const parsed = parseOrDeny(ctx, sessionId, ADMIN_RENAME_MESSAGE, message, {
          name: stringField,
        });
        if (parsed === null) return;
        if (rateLimited(ctx, sessionId, ADMIN_RENAME_MESSAGE, actor.userId, 'admin')) return;
        // The service checks `space.settings` first, then the Space name rule, then stores the
        // trimmed name with its event; a Member therefore gets forbidden even for a bad name.
        const result = await deps.moderation.renameSpace(ctx.spaceId, actor.userId, parsed.name);
        await finish(sessionId, ADMIN_RENAME_MESSAGE, result);
      },

      [ADMIN_ROTATE_INVITE_MESSAGE]: async (sessionId, message) => {
        const actor = ctx.actor(sessionId);
        if (actor === null) return;
        // The payload is `{}`; anything that is not an object is ignored like elsewhere.
        if (parseOrDeny(ctx, sessionId, ADMIN_ROTATE_INVITE_MESSAGE, message, {}) === null) return;
        if (rateLimited(ctx, sessionId, ADMIN_ROTATE_INVITE_MESSAGE, actor.userId, 'admin')) return;
        const result = await deps.moderation.rotateInvite(ctx.spaceId, actor.userId);
        if (!result.ok) {
          fail(sessionId, ADMIN_ROTATE_INVITE_MESSAGE, result.error);
          return;
        }
        // Connected sessions, the reconnection window, and member records are not touched
        // (Req 40.5). The new link goes to the requester only (Req 40.3, 40.10).
        const reply: AdminResult = {
          action: ADMIN_ROTATE_INVITE_MESSAGE,
          ok: true,
          inviteLink: absoluteInviteLink(result.value.inviteCode, deps.origins),
        };
        ctx.send(sessionId, ADMIN_RESULT_MESSAGE, reply);
      },
    };
  };
}

/** Performs the live effects of a committed action. */
async function perform(
  ctx: WorldContext,
  deps: AdminActionDeps,
  effects: ModerationEffects,
): Promise<void> {
  const none = noEffects();
  const e = { ...none, ...effects };
  if (e.pushRole !== null) ctx.setRole(e.pushRole.userId, e.pushRole.role);
  if (e.closeSessions !== null) {
    await deps.disconnectUser(e.closeSessions.userId, e.closeSessions.reason);
  }
  // A ban of an offline member has no Presence to close but still keeps media out.
  if (e.mediaUpdate?.kind === 'eject') deps.media?.eject(e.mediaUpdate.userId);
  if (e.removeDeskClaim !== null) deps.removeDeskClaim?.(e.removeDeskClaim.userId);
  if (e.spaceRenamed !== null) {
    ctx.broadcast(SPACE_RENAMED_MESSAGE, { name: e.spaceRenamed.name });
  }
  if (e.membersChanged) {
    ctx.broadcast(MEMBERS_CHANGED_MESSAGE, {}, (s) => hasPermission(s.role, 'members.view'));
  }
}
