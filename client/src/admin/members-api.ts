/**
 * Loads the member list (Req 36.3): `GET /api/spaces/:spaceId/members` with the session
 * cookie. The answer is `{ members: MemberListItem[] }` and includes offline and banned
 * members. Network errors, non-2xx answers, and bad bodies are all the same failure, so the
 * panel shows one message and a retry (Req 36.7).
 */
import { err, ok, type MemberListItem, type Result } from '@hollowmere/shared';
import { apiUrl } from '../net/server-url';

export const MEMBERS_LOAD_FAILED_MESSAGE = 'The member list could not be loaded.';

export type FetchMembers = (spaceId: string) => Promise<Result<MemberListItem[]>>;

export function membersPath(spaceId: string): string {
  return `/api/spaces/${encodeURIComponent(spaceId)}/members`;
}

const ROLES: ReadonlySet<string> = new Set(['OWNER', 'ADMIN', 'MEMBER', 'GUEST']);

/** One `MemberListItem` with every field of the right type, or null. */
export function parseMemberListItem(value: unknown): MemberListItem | null {
  if (value === null || typeof value !== 'object') return null;
  const { userId, displayName, role, banned, online, deskId } = value as Record<string, unknown>;
  if (typeof userId !== 'string' || userId === '') return null;
  if (displayName !== null && typeof displayName !== 'string') return null;
  if (typeof role !== 'string' || !ROLES.has(role)) return null;
  if (typeof banned !== 'boolean' || typeof online !== 'boolean') return null;
  if (deskId !== null && typeof deskId !== 'string') return null;
  return {
    userId,
    displayName,
    role: role as MemberListItem['role'],
    banned,
    online,
    deskId,
  };
}

/** Fetches the member list. Rows that do not parse are skipped. */
export async function fetchMembers(
  spaceId: string,
  doFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<Result<MemberListItem[]>> {
  let body: unknown;
  try {
    const response = await doFetch(apiUrl(membersPath(spaceId)), {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return err('members', MEMBERS_LOAD_FAILED_MESSAGE);
    body = await response.json();
  } catch {
    return err('members', MEMBERS_LOAD_FAILED_MESSAGE);
  }
  const list = (body as { members?: unknown } | null)?.members;
  if (!Array.isArray(list)) return err('members', MEMBERS_LOAD_FAILED_MESSAGE);
  const members: MemberListItem[] = [];
  for (const item of list) {
    const member = parseMemberListItem(item);
    if (member !== null) members.push(member);
  }
  return ok(members);
}

export const SETTINGS_LOAD_FAILED_MESSAGE = 'The Space settings could not be loaded.';

/** The answer of `GET /api/spaces/:spaceId/settings` (Req 40.10). */
export interface SpaceSettingsData {
  name: string;
  /** The current Invite_Link as an absolute URL. */
  inviteLink: string;
}

export type FetchSettings = (spaceId: string) => Promise<Result<SpaceSettingsData>>;

export function settingsPath(spaceId: string): string {
  return `/api/spaces/${encodeURIComponent(spaceId)}/settings`;
}

/**
 * Fetches the Space name and the current Invite_Link with the session cookie. The server
 * answers only a session whose Role holds `space.settings`. Network errors, non-2xx answers,
 * and bodies without a name and a link are one failure with one message.
 */
export async function fetchSettings(
  spaceId: string,
  doFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<Result<SpaceSettingsData>> {
  let body: unknown;
  try {
    const response = await doFetch(apiUrl(settingsPath(spaceId)), {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return err('settings', SETTINGS_LOAD_FAILED_MESSAGE);
    body = await response.json();
  } catch {
    return err('settings', SETTINGS_LOAD_FAILED_MESSAGE);
  }
  if (body === null || typeof body !== 'object') {
    return err('settings', SETTINGS_LOAD_FAILED_MESSAGE);
  }
  const { name, inviteLink } = body as Record<string, unknown>;
  if (typeof name !== 'string' || typeof inviteLink !== 'string' || inviteLink === '') {
    return err('settings', SETTINGS_LOAD_FAILED_MESSAGE);
  }
  return ok({ name, inviteLink });
}
