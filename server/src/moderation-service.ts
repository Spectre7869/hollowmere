/**
 * The ModerationService (Req 37 to 41). Every state-changing action runs in one
 * `SpaceStore.transaction` that re-reads the actor and target records, re-checks the
 * shared rule, writes the change with its `ModerationEvent`, and returns the live
 * effects. The room performs those effects only after the transaction commits, so a
 * rolled-back change has no live effect. The service makes no socket or LiveKit calls.
 *
 * Denials come from the Permission_Service and are identical for every target, so a
 * denial never reveals whether the target exists or what Role it holds (Req 35.6).
 */
import {
  err,
  ok,
  validateSpaceName,
  type Result,
  type SpaceRole,
  type TargetedAction,
} from '@hollowmere/shared';
import { ACCESS_FIELD, createPermissionService } from './permission-service';
import { ACCESS_DENIED_MESSAGE } from './session-service';
import { generateSpaceId, inviteLinkFor, SPACE_NOT_FOUND_MESSAGE } from './space-service';
import type { ModerationKind, NewModerationEvent, SpaceStore, SpaceTx } from './space-store';

/** Error field and message when a store or audit write fails and the change is rolled back. */
export const SAVE_FIELD = 'save';
export const SAVE_FAILED_MESSAGE = 'The change could not be saved.';

/** How many fresh Invite_Codes `rotateInvite` tries before giving up. */
export const INVITE_ROTATE_ATTEMPTS = 5;

/** What the room does after a committed action. Every field is null or false when nothing is to be done. */
export interface ModerationEffects {
  /** Send every session of the user `session:ended` with the reason, then close them. */
  closeSessions: { userId: string; reason: 'kicked' | 'banned' } | null;
  /** Push a `role` message to the user's sessions and update the room's role cache. */
  pushRole: { userId: string; role: SpaceRole } | null;
  /** `eject`: remove the user from LiveKit. `role`: recompute the user's screen-share permission. */
  mediaUpdate: { userId: string; kind: 'eject' | 'role' } | null;
  /** The user's DeskClaim was removed; the room patches `SpaceState.desks`. */
  removeDeskClaim: { userId: string } | null;
  /** Send `members:changed` (Req 36.5). */
  membersChanged: boolean;
  /** Broadcast `space:renamed` to every session. */
  spaceRenamed: { name: string } | null;
}

export function noEffects(): ModerationEffects {
  return {
    closeSessions: null,
    pushRole: null,
    mediaUpdate: null,
    removeDeskClaim: null,
    membersChanged: false,
    spaceRenamed: null,
  };
}

export interface RotatedInvite {
  inviteCode: string;
  /** The Invite_Link path for the new code; returned to the requesting session only. */
  inviteLink: string;
}

export interface ModerationServiceDeps {
  store: SpaceStore;
  /** Override for tests; defaults to `generateSpaceId` (16 random bytes, base64url). */
  newInviteCode?: () => string;
  /** Logs a failure the service handles itself; defaults to `console.error`. */
  log?: (message: string, error: unknown) => void;
}

export interface ModerationService {
  changeRole(
    spaceId: string,
    actorId: string,
    targetId: string,
    newRole: SpaceRole,
  ): Promise<Result<ModerationEffects>>;
  kick(spaceId: string, actorId: string, targetId: string): Promise<Result<ModerationEffects>>;
  ban(spaceId: string, actorId: string, targetId: string): Promise<Result<ModerationEffects>>;
  unban(spaceId: string, actorId: string, targetId: string): Promise<Result<ModerationEffects>>;
  renameSpace(
    spaceId: string,
    actorId: string,
    name: string,
  ): Promise<Result<ModerationEffects & { name: string }>>;
  rotateInvite(spaceId: string, actorId: string): Promise<Result<RotatedInvite>>;
  /**
   * Appends one event (desk assignment or clearing, moderator message deletion, channel
   * archive) in its own transaction. The actor must still be a member who is not banned.
   */
  recordEvent(event: NewModerationEvent): Promise<Result<void>>;
}

export function createModerationService(deps: ModerationServiceDeps): ModerationService {
  const { store } = deps;
  const newInviteCode = deps.newInviteCode ?? generateSpaceId;
  const log =
    deps.log ?? ((message: string, error: unknown): void => console.error(message, error));

  /** Runs `fn` in one transaction; a rejection (rolled back) becomes the generic save error. */
  async function run<T>(what: string, fn: (tx: SpaceTx) => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await store.transaction(fn);
    } catch (error) {
      log(`moderation: ${what} failed and was rolled back`, error);
      return err(SAVE_FIELD, SAVE_FAILED_MESSAGE);
    }
  }

  function event(
    spaceId: string,
    actorId: string,
    targetId: string | null,
    kind: ModerationKind,
    detail?: unknown,
  ): NewModerationEvent {
    return detail === undefined
      ? { spaceId, actorId, targetId, kind }
      : { spaceId, actorId, targetId, kind, detail };
  }

  async function changeRole(
    spaceId: string,
    actorId: string,
    targetId: string,
    newRole: SpaceRole,
  ): Promise<Result<ModerationEffects>> {
    return run('changeRole', async (tx) => {
      const grant = await createPermissionService(tx).authorizeTargeted(
        'role',
        spaceId,
        actorId,
        targetId,
        newRole,
      );
      if (!grant.ok) return grant;
      const from = grant.value.target.role;
      const updated = await tx.setMemberRole(spaceId, targetId, newRole);
      if (updated === null) throw new Error('target vanished during role change');
      let removedClaim = false;
      if (newRole === 'GUEST') removedClaim = await tx.deleteDeskClaimByUser(spaceId, targetId);
      // Ownership never moves (Req 37.5): a violated invariant rolls the change back.
      if ((await tx.countMembersWithRole(spaceId, 'OWNER')) !== 1) {
        throw new Error('Space must keep exactly one OWNER');
      }
      await tx.appendModerationEvent(
        event(spaceId, actorId, targetId, 'ROLE_CHANGE', { from, to: newRole }),
      );
      return ok<ModerationEffects>({
        ...noEffects(),
        pushRole: { userId: targetId, role: newRole },
        mediaUpdate: { userId: targetId, kind: 'role' },
        removeDeskClaim: removedClaim ? { userId: targetId } : null,
        membersChanged: true,
      });
    });
  }

  async function kick(
    spaceId: string,
    actorId: string,
    targetId: string,
  ): Promise<Result<ModerationEffects>> {
    const changed = await run('kick', async (tx) => {
      const grant = await createPermissionService(tx).authorizeTargeted(
        'kick',
        spaceId,
        actorId,
        targetId,
      );
      if (!grant.ok) return grant;
      const removedClaim = await tx.deleteDeskClaimByUser(spaceId, targetId);
      return ok<ModerationEffects>({
        ...noEffects(),
        closeSessions: { userId: targetId, reason: 'kicked' },
        mediaUpdate: { userId: targetId, kind: 'eject' },
        removeDeskClaim: removedClaim ? { userId: targetId } : null,
        membersChanged: true,
      });
    });
    if (!changed.ok) return changed;
    // A kick changes only the claim and the connection, so a failed audit write is logged
    // and the kick stands (Req 41.3). The audit is its own transaction because a failed
    // statement aborts a PostgreSQL transaction that continues after it.
    try {
      await store.transaction((tx) =>
        tx.appendModerationEvent(event(spaceId, actorId, targetId, 'KICK')),
      );
    } catch (error) {
      log('moderation: audit write for kick failed', error);
    }
    return changed;
  }

  async function setBan(
    kind: 'ban' | 'unban',
    spaceId: string,
    actorId: string,
    targetId: string,
  ): Promise<Result<ModerationEffects>> {
    const banning = kind === 'ban';
    return run(kind, async (tx) => {
      const grant = await createPermissionService(tx).authorizeTargeted(
        kind satisfies TargetedAction,
        spaceId,
        actorId,
        targetId,
      );
      if (!grant.ok) return grant;
      // Repeating the action changes nothing, writes no event, and succeeds (Req 39.7).
      if (grant.value.target.banned === banning) return ok(noEffects());
      await tx.setBanned(spaceId, targetId, banning);
      let removedClaim = false;
      if (banning) removedClaim = await tx.deleteDeskClaimByUser(spaceId, targetId);
      await tx.appendModerationEvent(event(spaceId, actorId, targetId, banning ? 'BAN' : 'UNBAN'));
      return ok<ModerationEffects>({
        ...noEffects(),
        closeSessions: banning ? { userId: targetId, reason: 'banned' } : null,
        mediaUpdate: banning ? { userId: targetId, kind: 'eject' } : null,
        removeDeskClaim: removedClaim ? { userId: targetId } : null,
        membersChanged: true,
      });
    });
  }

  async function renameSpace(
    spaceId: string,
    actorId: string,
    name: string,
  ): Promise<Result<ModerationEffects & { name: string }>> {
    return run('renameSpace', async (tx) => {
      const grant = await createPermissionService(tx).authorize(spaceId, actorId, 'space.settings');
      if (!grant.ok) return grant;
      const valid = validateSpaceName(name);
      if (!valid.ok) return valid;
      const space = await tx.findSpace(spaceId);
      if (space === null) return err('space', SPACE_NOT_FOUND_MESSAGE);
      await tx.renameSpace(spaceId, valid.value);
      await tx.appendModerationEvent(
        event(spaceId, actorId, null, 'SPACE_RENAME', { from: space.name, to: valid.value }),
      );
      return ok({ ...noEffects(), spaceRenamed: { name: valid.value }, name: valid.value });
    });
  }

  async function rotateInvite(spaceId: string, actorId: string): Promise<Result<RotatedInvite>> {
    let lastFailure: Result<RotatedInvite> = err(SAVE_FIELD, SAVE_FAILED_MESSAGE);
    for (let attempt = 0; attempt < INVITE_ROTATE_ATTEMPTS; attempt++) {
      const code = newInviteCode();
      let collided = false;
      const result = await run<RotatedInvite>('rotateInvite', async (tx) => {
        const grant = await createPermissionService(tx).authorize(
          spaceId,
          actorId,
          'space.settings',
        );
        if (!grant.ok) return grant;
        // The new code must differ from the current code of every Space, this one included.
        if ((await tx.findSpaceByInviteCode(code)) !== null) {
          collided = true;
          return err(SAVE_FIELD, SAVE_FAILED_MESSAGE);
        }
        if ((await tx.setInviteCode(spaceId, code)) === null) {
          return err('space', SPACE_NOT_FOUND_MESSAGE);
        }
        // The detail carries no Invite_Code (Req 41.4).
        await tx.appendModerationEvent(event(spaceId, actorId, null, 'INVITE_ROTATE'));
        return ok({ inviteCode: code, inviteLink: inviteLinkFor(code) });
      });
      if (result.ok) return result;
      // A lost race on the unique index rejects the write; a fresh code may succeed.
      if (!collided && result.error.field !== SAVE_FIELD) return result;
      lastFailure = result;
    }
    return lastFailure;
  }

  async function recordEvent(entry: NewModerationEvent): Promise<Result<void>> {
    return run('recordEvent', async (tx) => {
      const actor = await tx.findMember(entry.spaceId, entry.actorId);
      if (actor === null || actor.banned) return err(ACCESS_FIELD, ACCESS_DENIED_MESSAGE);
      await tx.appendModerationEvent(entry);
      return ok(undefined);
    });
  }

  return {
    changeRole,
    kick,
    ban: (spaceId, actorId, targetId) => setBan('ban', spaceId, actorId, targetId),
    unban: (spaceId, actorId, targetId) => setBan('unban', spaceId, actorId, targetId),
    renameSpace,
    rotateInvite,
    recordEvent,
  };
}
