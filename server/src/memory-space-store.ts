import type {
  DeskClaimRecord,
  MemberListEntry,
  MemberRecord,
  NewMember,
  NewModerationEvent,
  NewSpace,
  SpaceRecord,
  SpaceRole,
  SpaceStore,
  SpaceTx,
} from './space-store';

interface StoredSpace extends SpaceRecord {
  mapJson: unknown;
}

interface State {
  spaces: Map<string, StoredSpace>;
  /** Keyed by `memberKey(spaceId, userId)`, which makes (spaceId, userId) unique. */
  members: Map<string, MemberRecord>;
  /** Display names by user id; the store has no User table, so tests set them with setDisplayName. */
  displayNames: Map<string, string>;
  /** Keyed by memberKey(spaceId, deskId). */
  deskClaims: Map<string, DeskClaimRecord>;
  moderationEvents: StoredModerationEvent[];
}

interface StoredModerationEvent extends NewModerationEvent {
  detail: unknown;
}

export type SpaceTxOperation = keyof SpaceTx;

export interface MemorySpaceStoreOptions {
  /** Called before every operation; return true to make that operation reject (failure injection). */
  failOn?: (operation: SpaceTxOperation) => boolean;
}

function toRecord(space: StoredSpace): SpaceRecord {
  return {
    id: space.id,
    name: space.name,
    template: space.template,
    inviteCode: space.inviteCode,
  };
}

function memberKey(spaceId: string, userId: string): string {
  return `${spaceId}\u0000${userId}`;
}

/**
 * In-process `SpaceStore`. Transactions run one at a time against a deep copy of
 * the committed state; the copy replaces the committed state only when the
 * transaction's callback resolves, so a rejection leaves nothing behind. Calls
 * outside `transaction` run as single-operation transactions. Do not call the
 * store itself (instead of the `tx` argument) from inside a transaction callback:
 * that call waits for the running transaction and never starts.
 */
export class MemorySpaceStore implements SpaceStore {
  private state: State = {
    spaces: new Map(),
    members: new Map(),
    displayNames: new Map(),
    deskClaims: new Map(),
    moderationEvents: [],
  };
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: MemorySpaceStoreOptions = {}) {}

  transaction<T>(fn: (tx: SpaceTx) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const working = structuredClone(this.state);
      const tx = new MemorySpaceTx(working, this.options.failOn);
      try {
        const result = await fn(tx);
        this.state = working;
        return result;
      } finally {
        tx.close();
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  insertSpace(space: NewSpace): Promise<SpaceRecord> {
    return this.transaction((tx) => tx.insertSpace(space));
  }
  findSpace(spaceId: string): Promise<SpaceRecord | null> {
    return this.transaction((tx) => tx.findSpace(spaceId));
  }
  findSpaceMap(spaceId: string): Promise<unknown> {
    return this.transaction((tx) => tx.findSpaceMap(spaceId));
  }
  insertMember(member: NewMember): Promise<MemberRecord> {
    return this.transaction((tx) => tx.insertMember(member));
  }
  insertMemberIfAbsent(member: NewMember): Promise<boolean> {
    return this.transaction((tx) => tx.insertMemberIfAbsent(member));
  }
  findMember(spaceId: string, userId: string): Promise<MemberRecord | null> {
    return this.transaction((tx) => tx.findMember(spaceId, userId));
  }
  countMembersWithRole(spaceId: string, role: SpaceRole): Promise<number> {
    return this.transaction((tx) => tx.countMembersWithRole(spaceId, role));
  }

  findSpaceByInviteCode(inviteCode: string): Promise<SpaceRecord | null> {
    return this.transaction((tx) => tx.findSpaceByInviteCode(inviteCode));
  }
  setMemberRole(spaceId: string, userId: string, role: SpaceRole): Promise<MemberRecord | null> {
    return this.transaction((tx) => tx.setMemberRole(spaceId, userId, role));
  }
  setBanned(spaceId: string, userId: string, banned: boolean): Promise<MemberRecord | null> {
    return this.transaction((tx) => tx.setBanned(spaceId, userId, banned));
  }
  listMembers(spaceId: string): Promise<MemberListEntry[]> {
    return this.transaction((tx) => tx.listMembers(spaceId));
  }
  renameSpace(spaceId: string, name: string): Promise<SpaceRecord | null> {
    return this.transaction((tx) => tx.renameSpace(spaceId, name));
  }
  setInviteCode(spaceId: string, inviteCode: string): Promise<SpaceRecord | null> {
    return this.transaction((tx) => tx.setInviteCode(spaceId, inviteCode));
  }
  listDeskClaims(spaceId: string): Promise<DeskClaimRecord[]> {
    return this.transaction((tx) => tx.listDeskClaims(spaceId));
  }
  upsertDeskClaim(claim: DeskClaimRecord): Promise<DeskClaimRecord> {
    return this.transaction((tx) => tx.upsertDeskClaim(claim));
  }
  deleteDeskClaimByDesk(spaceId: string, deskId: string): Promise<boolean> {
    return this.transaction((tx) => tx.deleteDeskClaimByDesk(spaceId, deskId));
  }
  deleteDeskClaimByUser(spaceId: string, userId: string): Promise<boolean> {
    return this.transaction((tx) => tx.deleteDeskClaimByUser(spaceId, userId));
  }
  appendModerationEvent(event: NewModerationEvent): Promise<void> {
    return this.transaction((tx) => tx.appendModerationEvent(event));
  }

  /** Committed counts, for tests that check nothing partial was stored. */
  counts(): { spaces: number; members: number } {
    return { spaces: this.state.spaces.size, members: this.state.members.size };
  }

  /** Sets a committed member's banned flag outside any transaction, for tests. Returns false if there is no such member. */
  forceBan(spaceId: string, userId: string, banned: boolean): boolean {
    const member = this.state.members.get(memberKey(spaceId, userId));
    if (!member) return false;
    member.banned = banned;
    return true;
  }

  /** Sets the display name listMembers reports for a user, for tests (the store has no User table). */
  setDisplayName(userId: string, displayName: string): void {
    this.state.displayNames.set(userId, displayName);
  }

  /** Committed moderation events of a Space (copies), oldest first, for tests. */
  moderationEventsOf(spaceId: string): NewModerationEvent[] {
    return this.state.moderationEvents
      .filter((e) => e.spaceId === spaceId)
      .map((e) => structuredClone(e));
  }

  /** Committed members of a Space (copies), for tests. */
  membersOf(spaceId: string): MemberRecord[] {
    return [...this.state.members.values()]
      .filter((m) => m.spaceId === spaceId)
      .map((m) => ({ ...m }));
  }
}

class MemorySpaceTx implements SpaceTx {
  private open = true;

  constructor(
    private readonly state: State,
    private readonly failOn: MemorySpaceStoreOptions['failOn'],
  ) {}

  close(): void {
    this.open = false;
  }

  private begin(operation: SpaceTxOperation): void {
    if (!this.open) throw new Error('transaction is already finished');
    if (this.failOn?.(operation)) throw new Error(`injected failure in ${operation}`);
  }

  async insertSpace(space: NewSpace): Promise<SpaceRecord> {
    this.begin('insertSpace');
    if (this.state.spaces.has(space.id)) throw new Error(`Space ${space.id} already exists`);
    this.assertInviteCodeFree(space.inviteCode, space.id);
    const stored: StoredSpace = {
      id: space.id,
      name: space.name,
      template: space.template,
      inviteCode: space.inviteCode,
      mapJson: structuredClone(space.mapJson),
    };
    this.state.spaces.set(space.id, stored);
    return toRecord(stored);
  }

  async findSpace(spaceId: string): Promise<SpaceRecord | null> {
    this.begin('findSpace');
    const space = this.state.spaces.get(spaceId);
    return space ? toRecord(space) : null;
  }

  /** Rejects when a Space other than `ownerId` already uses `inviteCode` (unique index). */
  private assertInviteCodeFree(inviteCode: string, ownerId: string): void {
    for (const s of this.state.spaces.values()) {
      if (s.id !== ownerId && s.inviteCode === inviteCode) {
        throw new Error('duplicate Invite_Code');
      }
    }
  }

  private requireSpace(spaceId: string): StoredSpace {
    const space = this.state.spaces.get(spaceId);
    if (!space) throw new Error(`Space ${spaceId} does not exist`);
    return space;
  }

  async findSpaceByInviteCode(inviteCode: string): Promise<SpaceRecord | null> {
    this.begin('findSpaceByInviteCode');
    for (const s of this.state.spaces.values()) if (s.inviteCode === inviteCode) return toRecord(s);
    return null;
  }

  async setMemberRole(
    spaceId: string,
    userId: string,
    role: SpaceRole,
  ): Promise<MemberRecord | null> {
    this.begin('setMemberRole');
    const member = this.state.members.get(memberKey(spaceId, userId));
    if (!member) return null;
    member.role = role;
    return { ...member };
  }

  async setBanned(spaceId: string, userId: string, banned: boolean): Promise<MemberRecord | null> {
    this.begin('setBanned');
    const member = this.state.members.get(memberKey(spaceId, userId));
    if (!member) return null;
    member.banned = banned;
    return { ...member };
  }

  async listMembers(spaceId: string): Promise<MemberListEntry[]> {
    this.begin('listMembers');
    return [...this.state.members.values()]
      .filter((m) => m.spaceId === spaceId)
      .map((m) => ({ ...m, displayName: this.state.displayNames.get(m.userId) ?? null }));
  }

  async renameSpace(spaceId: string, name: string): Promise<SpaceRecord | null> {
    this.begin('renameSpace');
    const space = this.state.spaces.get(spaceId);
    if (!space) return null;
    space.name = name;
    return toRecord(space);
  }

  async setInviteCode(spaceId: string, inviteCode: string): Promise<SpaceRecord | null> {
    this.begin('setInviteCode');
    const space = this.state.spaces.get(spaceId);
    if (!space) return null;
    this.assertInviteCodeFree(inviteCode, spaceId);
    space.inviteCode = inviteCode;
    return toRecord(space);
  }

  async listDeskClaims(spaceId: string): Promise<DeskClaimRecord[]> {
    this.begin('listDeskClaims');
    return [...this.state.deskClaims.values()]
      .filter((c) => c.spaceId === spaceId)
      .map((c) => ({ ...c }));
  }

  async upsertDeskClaim(claim: DeskClaimRecord): Promise<DeskClaimRecord> {
    this.begin('upsertDeskClaim');
    this.requireSpace(claim.spaceId);
    for (const [key, c] of this.state.deskClaims) {
      if (c.spaceId === claim.spaceId && (c.deskId === claim.deskId || c.userId === claim.userId)) {
        this.state.deskClaims.delete(key);
      }
    }
    const stored = { ...claim };
    this.state.deskClaims.set(memberKey(claim.spaceId, claim.deskId), stored);
    return { ...stored };
  }

  async deleteDeskClaimByDesk(spaceId: string, deskId: string): Promise<boolean> {
    this.begin('deleteDeskClaimByDesk');
    return this.state.deskClaims.delete(memberKey(spaceId, deskId));
  }

  async deleteDeskClaimByUser(spaceId: string, userId: string): Promise<boolean> {
    this.begin('deleteDeskClaimByUser');
    for (const [key, c] of this.state.deskClaims) {
      if (c.spaceId === spaceId && c.userId === userId) {
        this.state.deskClaims.delete(key);
        return true;
      }
    }
    return false;
  }

  async appendModerationEvent(event: NewModerationEvent): Promise<void> {
    this.begin('appendModerationEvent');
    this.requireSpace(event.spaceId);
    this.state.moderationEvents.push(structuredClone({ ...event, detail: event.detail ?? null }));
  }

  async findSpaceMap(spaceId: string): Promise<unknown> {
    this.begin('findSpaceMap');
    const space = this.state.spaces.get(spaceId);
    return space ? structuredClone(space.mapJson) : null;
  }

  async insertMember(member: NewMember): Promise<MemberRecord> {
    this.begin('insertMember');
    if (!this.state.spaces.has(member.spaceId)) {
      throw new Error(`Space ${member.spaceId} does not exist`);
    }
    const key = memberKey(member.spaceId, member.userId);
    if (this.state.members.has(key)) throw new Error('duplicate Space_Member');
    const stored: MemberRecord = { ...member, banned: false };
    this.state.members.set(key, stored);
    return { ...stored };
  }

  async insertMemberIfAbsent(member: NewMember): Promise<boolean> {
    this.begin('insertMemberIfAbsent');
    if (!this.state.spaces.has(member.spaceId)) {
      throw new Error(`Space ${member.spaceId} does not exist`);
    }
    const key = memberKey(member.spaceId, member.userId);
    if (this.state.members.has(key)) return false;
    this.state.members.set(key, { ...member, banned: false });
    return true;
  }

  async findMember(spaceId: string, userId: string): Promise<MemberRecord | null> {
    this.begin('findMember');
    const member = this.state.members.get(memberKey(spaceId, userId));
    return member ? { ...member } : null;
  }

  async countMembersWithRole(spaceId: string, role: SpaceRole): Promise<number> {
    this.begin('countMembersWithRole');
    let n = 0;
    for (const m of this.state.members.values()) if (m.spaceId === spaceId && m.role === role) n++;
    return n;
  }
}
