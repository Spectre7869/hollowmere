import type { ValidationError } from './result';

/** An Invite_Code is 16 random bytes encoded as 22 base64url characters (Req 40.3). */
export const INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** Current Invite_Code of each Space, keyed by code and valued by Space id. */
export type InviteCodeMap = ReadonlyMap<string, string>;

export type RotateInviteResult =
  { ok: true; value: InviteCodeMap } | { ok: false; error: ValidationError; codes: InviteCodeMap };

/** Returns the Space id that holds `code`, or undefined when no Space does (Req 40.4). */
export function resolveInviteCode(codes: InviteCodeMap, code: string): string | undefined {
  return codes.get(code);
}

/**
 * Replaces the Invite_Code of `spaceId` with `newCode` and returns a new mapping.
 * The old code stops resolving and every other Space's code is unchanged (Req 40.6).
 * If another Space holds `newCode`, or `newCode` is malformed, the result is an error
 * that carries the unchanged mapping. The input mapping is never modified.
 */
export function rotateInviteCodes(
  codes: InviteCodeMap,
  spaceId: string,
  newCode: string,
): RotateInviteResult {
  if (!INVITE_CODE_PATTERN.test(newCode)) {
    return {
      ok: false,
      error: { field: 'inviteCode', message: 'Invite code must be 22 base64url characters.' },
      codes,
    };
  }
  const holder = codes.get(newCode);
  if (holder !== undefined && holder !== spaceId) {
    return {
      ok: false,
      error: { field: 'inviteCode', message: 'Another Space already uses this invite code.' },
      codes,
    };
  }
  const next = new Map<string, string>();
  for (const [code, id] of codes) {
    if (id !== spaceId) next.set(code, id);
  }
  next.set(newCode, spaceId);
  return { ok: true, value: next };
}
