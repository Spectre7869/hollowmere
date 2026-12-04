/**
 * Saves the name and Avatar_Config on the User record with `PUT /api/me` (Req 3.4, 3.13).
 * The request is same-origin by default (Vite proxies `/api` in dev, the CDN in production)
 * and carries the session cookie; see `../net/server-url.ts` for a cross-origin server.
 */
import { err, ok, type AvatarConfig, type Result } from '@hollowmere/shared';
import { apiUrl } from '../net/server-url';

export const PROFILE_PATH = '/api/me';

/** Shown when the save fails for any reason; the selections stay as they are (Req 3.13). */
export const SAVE_FAILED_MESSAGE = 'Saving failed. Your choices are kept, so you can try again.';

export interface SavedProfile {
  displayName: string;
  avatarConfig: unknown;
}

export type SaveProfile = (
  name: string,
  avatarConfig: AvatarConfig,
) => Promise<Result<SavedProfile>>;

/** Puts the profile. Network errors, non-2xx answers, and unreadable bodies are failures. */
export async function saveProfile(
  name: string,
  avatarConfig: AvatarConfig,
  doFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<Result<SavedProfile>> {
  let response: Response;
  try {
    response = await doFetch(apiUrl(PROFILE_PATH), {
      method: 'PUT',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, avatarConfig }),
    });
  } catch {
    return err('network', SAVE_FAILED_MESSAGE);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const detail = (body as { error?: { field?: unknown; message?: unknown } } | null)?.error;
    const field = typeof detail?.field === 'string' ? detail.field : 'profile';
    // A 400 names the rejected field; anything else is a storage or session failure.
    const message =
      response.status === 400 && typeof detail?.message === 'string'
        ? `${SAVE_FAILED_MESSAGE} (${detail.message})`
        : SAVE_FAILED_MESSAGE;
    return err(field, message);
  }
  const user = (body as { user?: { displayName?: unknown; avatarConfig?: unknown } } | null)?.user;
  if (typeof user?.displayName !== 'string') return err('profile', SAVE_FAILED_MESSAGE);
  return ok({ displayName: user.displayName, avatarConfig: user.avatarConfig ?? null });
}
