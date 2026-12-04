import { randomBytes } from 'node:crypto';
import { err, ok, validateSpaceName, type Result } from '@hollowmere/shared';
import type { MemberRecord, SpaceRecord, SpaceStore } from './space-store';
import type { TemplateCatalog } from './space-templates';

/**
 * Space ids are 16 crypto-random bytes in base64url: 22 URL-safe characters and
 * 128 bits, so an Invite_Link cannot be guessed from another one (Req 2.2).
 */
export const SPACE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export function generateSpaceId(): string {
  return randomBytes(16).toString('base64url');
}

export const SPACE_NOT_CREATED_MESSAGE = 'Space could not be created';
export const SPACE_NOT_FOUND_MESSAGE = 'Space not found';

export function isSpaceId(value: string): boolean {
  return SPACE_ID_PATTERN.test(value);
}

/** The Invite_Link path for a Space. It encodes only the Space id (Req 2.2). */
export function inviteLinkFor(spaceId: string): string {
  return `/s/${spaceId}`;
}

/**
 * The absolute Invite_Link for an Invite_Code. The origin is the configured public origin,
 * else the first allowed origin, else `fallbackOrigin` (the HTTP route passes the request's
 * own origin); with none of them the link stays a path. The settings route and the rotate
 * handler both call this, so they always agree.
 */
export function absoluteInviteLink(
  inviteCode: string,
  origins: { publicOrigin?: string | null; allowedOrigins?: readonly string[] },
  fallbackOrigin?: string,
): string {
  const origin = origins.publicOrigin ?? origins.allowedOrigins?.[0] ?? fallbackOrigin ?? '';
  return `${origin.replace(/\/$/, '')}${inviteLinkFor(inviteCode)}`;
}

const INVITE_PATH = /^\/s\/([A-Za-z0-9_-]{22})\/?$/;

/**
 * Extracts the Space id from an Invite_Link, given either as the path
 * (`/s/{spaceId}`) or as an absolute http(s) URL with that path. Pure: no
 * storage access, so malformed links are rejected without a query (Req 1.3).
 */
export function parseInviteLink(link: string): Result<string> {
  if (typeof link !== 'string' || link.length > 2048) return err('invite', SPACE_NOT_FOUND_MESSAGE);
  let path = link;
  if (!link.startsWith('/')) {
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      return err('invite', SPACE_NOT_FOUND_MESSAGE);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return err('invite', SPACE_NOT_FOUND_MESSAGE);
    }
    path = url.pathname;
  }
  const id = INVITE_PATH.exec(path)?.[1];
  return id === undefined ? err('invite', SPACE_NOT_FOUND_MESSAGE) : ok(id);
}

export interface CreatedSpace {
  space: SpaceRecord;
  owner: MemberRecord;
  inviteLink: string;
}

export interface EnsuredMember {
  member: MemberRecord;
  /** True when this call created the Guest record (Req 2.4); false when one already existed (Req 2.6). */
  created: boolean;
}

export interface SpaceServiceDeps {
  store: SpaceStore;
  templates: TemplateCatalog;
  /** Override for tests; defaults to `generateSpaceId`. Must return ids matching `SPACE_ID_PATTERN`. */
  newSpaceId?: () => string;
  /** Override for tests; defaults to generateSpaceId. Must return codes matching SPACE_ID_PATTERN. */
  newInviteCode?: () => string;
  /** The Role a first-time joiner gets (HOLLOWMERE_JOIN_ROLE, Req 58.7); defaults to GUEST. */
  joinRole?: 'GUEST' | 'MEMBER';
}

export interface SpaceService {
  createSpace(userId: string, templateName: string, name: string): Promise<Result<CreatedSpace>>;
  resolveInvite(link: string): Promise<Result<SpaceRecord>>;
  ensureMember(spaceId: string, userId: string): Promise<Result<EnsuredMember>>;
}

/**
 * The Space_Service (Req 2). Expected failures (bad name, unknown Template,
 * malformed or unknown Invite_Link) are returned as `Result` errors.
 * `createSpace` also turns every storage failure into "Space could not be
 * created" (Req 2.8); `resolveInvite` and `ensureMember` let storage failures
 * reject, so callers can tell "not found" apart from "service error" (Req 1.3, 1.9).
 */
export function createSpaceService(deps: SpaceServiceDeps): SpaceService {
  const { store, templates } = deps;
  const newSpaceId = deps.newSpaceId ?? generateSpaceId;
  const newInviteCode = deps.newInviteCode ?? generateSpaceId;
  const joinRole = deps.joinRole ?? 'GUEST';

  async function createSpace(
    userId: string,
    templateName: string,
    name: string,
  ): Promise<Result<CreatedSpace>> {
    const trimmed = validateSpaceName(name);
    if (!trimmed.ok) return trimmed;
    const template = templates.get(templateName);
    if (template === undefined) {
      return err('template', `Template "${templateName}" does not exist`);
    }
    if (typeof userId !== 'string' || userId === '') return err('userId', 'userId is required');

    try {
      const id = newSpaceId();
      const inviteCode = newInviteCode();
      if (!isSpaceId(id) || !isSpaceId(inviteCode)) throw new Error('generated id is malformed');
      return await store.transaction(async (tx) => {
        const space = await tx.insertSpace({
          id,
          name: trimmed.value,
          template: templateName,
          inviteCode,
          // The Space's own deep copy: later edits to it never reach the Template (Req 2.1).
          mapJson: structuredClone(template),
        });
        const owner = await tx.insertMember({ spaceId: id, userId, role: 'OWNER' });
        // Exactly one Owner per Space (Req 2.3); anything else rolls the Space back.
        if ((await tx.countMembersWithRole(id, 'OWNER')) !== 1) {
          throw new Error('Space must have exactly one Owner');
        }
        return ok({ space, owner, inviteLink: inviteLinkFor(space.inviteCode) });
      });
    } catch {
      return err('space', SPACE_NOT_CREATED_MESSAGE);
    }
  }

  async function resolveInvite(link: string): Promise<Result<SpaceRecord>> {
    const code = parseInviteLink(link);
    if (!code.ok) return code;
    const space = await store.findSpaceByInviteCode(code.value);
    return space ? ok(space) : err('invite', SPACE_NOT_FOUND_MESSAGE);
  }

  async function ensureMember(spaceId: string, userId: string): Promise<Result<EnsuredMember>> {
    if (typeof spaceId !== 'string' || !isSpaceId(spaceId)) {
      return err('spaceId', SPACE_NOT_FOUND_MESSAGE);
    }
    if (typeof userId !== 'string' || userId === '') return err('userId', 'userId is required');

    return store.transaction(async (tx) => {
      if ((await tx.findSpace(spaceId)) === null) return err('spaceId', SPACE_NOT_FOUND_MESSAGE);
      const existing = await tx.findMember(spaceId, userId);
      // An existing record keeps its Role and banned flag (Req 2.6).
      if (existing) return ok({ member: existing, created: false });
      // Joining grants the configured join Role, Guest or Member, never Owner, so the Owner
      // count is untouched (Req 2.3, 2.4, 58.7). A concurrent join may have inserted the
      // record first; then that record is kept as is.
      const created = await tx.insertMemberIfAbsent({ spaceId, userId, role: joinRole });
      const member = await tx.findMember(spaceId, userId);
      if (member === null) throw new Error('Space_Member was not stored');
      return ok({ member, created });
    });
  }

  return { createSpace, resolveInvite, ensureMember };
}
