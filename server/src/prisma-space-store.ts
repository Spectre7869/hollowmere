import type { Prisma, PrismaClient } from './generated/prisma/client.js';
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

type Db = PrismaClient | Prisma.TransactionClient;

const SPACE_FIELDS = { id: true, name: true, template: true, inviteCode: true } as const;
const MEMBER_FIELDS = { spaceId: true, userId: true, role: true, banned: true } as const;

const DESK_CLAIM_FIELDS = {
  spaceId: true,
  deskId: true,
  userId: true,
  assignedById: true,
} as const;

class PrismaSpaceTx implements SpaceTx {
  constructor(protected readonly db: Db) {}

  insertSpace(space: NewSpace): Promise<SpaceRecord> {
    return this.db.space.create({
      data: {
        id: space.id,
        name: space.name,
        template: space.template,
        inviteCode: space.inviteCode,
        mapJson: space.mapJson as Prisma.InputJsonValue,
      },
      select: SPACE_FIELDS,
    });
  }

  findSpace(spaceId: string): Promise<SpaceRecord | null> {
    return this.db.space.findUnique({ where: { id: spaceId }, select: SPACE_FIELDS });
  }

  async findSpaceMap(spaceId: string): Promise<unknown> {
    const space = await this.db.space.findUnique({
      where: { id: spaceId },
      select: { mapJson: true },
    });
    return space ? space.mapJson : null;
  }

  insertMember(member: NewMember): Promise<MemberRecord> {
    return this.db.spaceMember.create({
      data: { spaceId: member.spaceId, userId: member.userId, role: member.role },
      select: MEMBER_FIELDS,
    });
  }

  async insertMemberIfAbsent(member: NewMember): Promise<boolean> {
    // INSERT ... ON CONFLICT DO NOTHING on the (spaceId, userId) unique key: a
    // concurrent join of the same visitor neither fails nor aborts the transaction.
    const { count } = await this.db.spaceMember.createMany({
      data: [{ spaceId: member.spaceId, userId: member.userId, role: member.role }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  findMember(spaceId: string, userId: string): Promise<MemberRecord | null> {
    return this.db.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
      select: MEMBER_FIELDS,
    });
  }

  countMembersWithRole(spaceId: string, role: SpaceRole): Promise<number> {
    return this.db.spaceMember.count({ where: { spaceId, role } });
  }

  findSpaceByInviteCode(inviteCode: string): Promise<SpaceRecord | null> {
    return this.db.space.findUnique({ where: { inviteCode }, select: SPACE_FIELDS });
  }

  async setMemberRole(
    spaceId: string,
    userId: string,
    role: SpaceRole,
  ): Promise<MemberRecord | null> {
    const { count } = await this.db.spaceMember.updateMany({
      where: { spaceId, userId },
      data: { role },
    });
    return count === 0 ? null : this.findMember(spaceId, userId);
  }

  async setBanned(spaceId: string, userId: string, banned: boolean): Promise<MemberRecord | null> {
    const { count } = await this.db.spaceMember.updateMany({
      where: { spaceId, userId },
      data: { banned },
    });
    return count === 0 ? null : this.findMember(spaceId, userId);
  }

  async listMembers(spaceId: string): Promise<MemberListEntry[]> {
    const rows = await this.db.spaceMember.findMany({
      where: { spaceId },
      select: { ...MEMBER_FIELDS, user: { select: { displayName: true } } },
      orderBy: { id: 'asc' },
    });
    return rows.map(({ user, ...member }) => ({ ...member, displayName: user.displayName }));
  }

  async renameSpace(spaceId: string, name: string): Promise<SpaceRecord | null> {
    const { count } = await this.db.space.updateMany({ where: { id: spaceId }, data: { name } });
    return count === 0 ? null : this.findSpace(spaceId);
  }

  /** A duplicate code violates the unique index on `Space.inviteCode` and rejects. */
  async setInviteCode(spaceId: string, inviteCode: string): Promise<SpaceRecord | null> {
    const { count } = await this.db.space.updateMany({
      where: { id: spaceId },
      data: { inviteCode },
    });
    return count === 0 ? null : this.findSpace(spaceId);
  }

  async listDeskClaims(spaceId: string): Promise<DeskClaimRecord[]> {
    return this.db.deskClaim.findMany({
      where: { spaceId },
      select: DESK_CLAIM_FIELDS,
      orderBy: { createdAt: 'asc' },
    });
  }

  upsertDeskClaim(claim: DeskClaimRecord): Promise<DeskClaimRecord> {
    const run = async (db: Db): Promise<DeskClaimRecord> => {
      // Free both unique keys first: the desk (another member's claim) and the member (another desk).
      await db.deskClaim.deleteMany({
        where: {
          spaceId: claim.spaceId,
          OR: [{ deskId: claim.deskId }, { userId: claim.userId }],
        },
      });
      return db.deskClaim.create({
        data: {
          spaceId: claim.spaceId,
          deskId: claim.deskId,
          userId: claim.userId,
          assignedById: claim.assignedById,
        },
        select: DESK_CLAIM_FIELDS,
      });
    };
    // Called on the store itself (no surrounding transaction), the two statements get their own.
    return '$transaction' in this.db ? this.db.$transaction(run) : run(this.db);
  }

  async deleteDeskClaimByDesk(spaceId: string, deskId: string): Promise<boolean> {
    const { count } = await this.db.deskClaim.deleteMany({ where: { spaceId, deskId } });
    return count > 0;
  }

  async deleteDeskClaimByUser(spaceId: string, userId: string): Promise<boolean> {
    const { count } = await this.db.deskClaim.deleteMany({ where: { spaceId, userId } });
    return count > 0;
  }

  async appendModerationEvent(event: NewModerationEvent): Promise<void> {
    await this.db.moderationEvent.create({
      data: {
        spaceId: event.spaceId,
        actorId: event.actorId,
        targetId: event.targetId,
        kind: event.kind,
        ...(event.detail === undefined ? {} : { detail: event.detail as Prisma.InputJsonValue }),
      },
    });
  }
}

/** `SpaceStore` over PostgreSQL. `transaction` uses a Prisma interactive transaction. */
export class PrismaSpaceStore extends PrismaSpaceTx implements SpaceStore {
  constructor(private readonly client: PrismaClient) {
    super(client);
  }

  transaction<T>(fn: (tx: SpaceTx) => Promise<T>): Promise<T> {
    return this.client.$transaction((tx) => fn(new PrismaSpaceTx(tx)));
  }
}
