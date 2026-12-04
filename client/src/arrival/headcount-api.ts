/**
 * The arrival headcount (Req 61.8): `GET /api/spaces/:code/count` gives how many Avatars
 * are in the Space now. Any failure, or a body that is not a count, means no headcount.
 */
import { apiUrl } from '../net/server-url';

/** Same-origin path of the headcount endpoint for an Invite_Code. */
export function countPath(code: string): string {
  return `/api/spaces/${encodeURIComponent(code)}/count`;
}

/** The `online` count of a 200 body, or null. */
export function parseHeadcount(body: unknown): number | null {
  if (typeof body !== 'object' || body === null) return null;
  const online = (body as Record<string, unknown>)['online'];
  return Number.isSafeInteger(online) && (online as number) >= 0 ? (online as number) : null;
}

/** Reads the headcount; null on a network error, a non-200 answer, or a bad body. */
export async function fetchHeadcount(
  code: string,
  doFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<number | null> {
  try {
    const response = await doFetch(apiUrl(countPath(code)), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return parseHeadcount(await response.json());
  } catch {
    return null;
  }
}

/** The line on the arrival screens, or null when there is nothing to show (Req 61.8). */
export function headcountText(online: number | null): string | null {
  if (online === null || !(online > 0)) return null;
  return online === 1
    ? '1 spirit is haunting the office right now'
    : `${online} spirits are haunting the office right now`;
}
