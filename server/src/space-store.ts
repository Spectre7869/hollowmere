/**
 * Storage interface behind the Space_Service (Req 2). The service only talks to
 * this interface, so it runs the same against PostgreSQL (`PrismaSpaceStore`)
 * and against the in-memory store used in tests (`MemorySpaceStore`).
 */

import type { SpaceRole } from '@hollowmere/shared';

/** Space_Member Role (Req 2.3). Declared in `shared`; re-exported for existing server imports. */
export type { SpaceRole };

export interface SpaceRecord {
  id: string;
  name: string;
  template: string;
  /**
   * The Invite_Code that the Invite_Link carries (Req 40.9). Separate from id, which
   * stays stable for rooms, storage, and every other reference; Owners and Admins can replace it.
   */
  inviteCode: string;
}

export interface NewSpace extends SpaceRecord {
  /** The Space's own copy of the Template Map_File document (Req 2.1). */
  mapJson: unknown;
}

export interface MemberRecord {
  spaceId: string;
  userId: string;
  role: SpaceRole;
  banned: boolean;
}

/** A member row joined with the User's display name (null until the User saves one). */
export interface MemberListEntry extends MemberRecord {
  displayName: string | null;
}

/** One claimed Desk: at most one claim per desk and at most one per member in a Space (Req 42.12). */
export interface DeskClaimRecord {
  spaceId: string;
  deskId: string;
  userId: string;
  /** The Owner or Admin who assigned the desk; null for a self-claim. */
  assignedById: string | null;
}

export type ModerationKind =
  | 'ROLE_CHANGE'
  | 'KICK'
  | 'BAN'
  | 'UNBAN'
  | 'SPACE_RENAME'
  | 'INVITE_ROTATE'
  | 'DESK_ASSIGN'
  | 'DESK_CLEAR'
  | 'MESSAGE_DELETE'
  | 'CHANNEL_ARCHIVE';

export interface NewModerationEvent {
  spaceId: string;
  actorId: string;
  targetId: string | null;
  kind: ModerationKind;
  /** Small JSON detail such as { from, to }; never message bodies or invite codes. */
  detail?: unknown;
}

export interface NewMember {
  spaceId: string;
  userId: string;
  role: SpaceRole;
}

/** Operations available inside one transaction. Any rejection rolls the whole transaction back. */
export interface SpaceTx {
  /** Inserts a Space. Rejects if a Space with the same id exists. */
  insertSpace(space: NewSpace): Promise<SpaceRecord>;
  findSpace(spaceId: string): Promise<SpaceRecord | null>;
  /** The Space's stored map document, or null if the Space does not exist. */
  findSpaceMap(spaceId: string): Promise<unknown>;
  /** Inserts a member (banned = false). Rejects on a duplicate (spaceId, userId) or a missing Space. */
  insertMember(member: NewMember): Promise<MemberRecord>;
  /**
   * Inserts a member (banned = false) unless one already exists for (spaceId, userId),
   * in which case the existing record is left unchanged. Never fails on a duplicate,
   * so concurrent joins of the same visitor cannot abort the transaction.
   * Resolves to true when this call inserted the record.
   */
  insertMemberIfAbsent(member: NewMember): Promise<boolean>;
  findMember(spaceId: string, userId: string): Promise<MemberRecord | null>;
  countMembersWithRole(spaceId: string, role: SpaceRole): Promise<number>;

  /** The Space whose current Invite_Code is inviteCode, or null. A replaced code finds nothing. */
  findSpaceByInviteCode(inviteCode: string): Promise<SpaceRecord | null>;
  /** Sets a member's Role. Resolves to the updated record, or null if there is no such member. */
  setMemberRole(spaceId: string, userId: string, role: SpaceRole): Promise<MemberRecord | null>;
  /** Sets a member's banned flag. Resolves to the updated record, or null if there is no such member. */
  setBanned(spaceId: string, userId: string, banned: boolean): Promise<MemberRecord | null>;
  /** Every member of the Space, including banned ones, with the User's display name. */
  listMembers(spaceId: string): Promise<MemberListEntry[]>;
  /** Sets the Space name. Resolves to the updated Space, or null if there is no such Space. */
  renameSpace(spaceId: string, name: string): Promise<SpaceRecord | null>;
  /**
   * Replaces the Invite_Code. Rejects if another Space already has that code.
   * Resolves to the updated Space, or null if there is no such Space.
   */
  setInviteCode(spaceId: string, inviteCode: string): Promise<SpaceRecord | null>;
  listDeskClaims(spaceId: string): Promise<DeskClaimRecord[]>;
  /**
   * Stores a claim and keeps both uniqueness rules: any other claim on the same desk and
   * any other claim by the same member are removed first. Rejects if the Space does not exist.
   */
  upsertDeskClaim(claim: DeskClaimRecord): Promise<DeskClaimRecord>;
  /** Removes the claim on a desk. Resolves to true when a claim was removed. */
  deleteDeskClaimByDesk(spaceId: string, deskId: string): Promise<boolean>;
  /** Removes a member's claim. Resolves to true when a claim was removed. */
  deleteDeskClaimByUser(spaceId: string, userId: string): Promise<boolean>;
  /** Appends one entry to the moderation log. Rejects if the Space does not exist. */
  appendModerationEvent(event: NewModerationEvent): Promise<void>;
}

export interface SpaceStore extends SpaceTx {
  /**
   * Runs `fn` in one transaction. If `fn` rejects, nothing it wrote is kept and
   * the rejection is passed on; otherwise every write is committed together.
   */
  transaction<T>(fn: (tx: SpaceTx) => Promise<T>): Promise<T>;
}
