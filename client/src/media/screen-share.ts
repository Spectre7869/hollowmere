/**
 * Screen-share start failures (Req 52.3), pure. `classifyShareError` reads only an error's
 * `name` and `message`, so it works for browser `DOMException`s, LiveKit errors, and plain
 * objects alike. In every case nothing is published and the control stays idle.
 *
 * Browsers report a closed picker and a real block with the same `NotAllowedError`, so the
 * message decides: Chrome says "Permission denied by system" when the operating system
 * blocks capture and "…disallowed by permissions policy" when the page may not capture,
 * while a cancelled picker says "Permission denied" (Chrome) or "The request is not
 * allowed…" (Firefox, Safari). Only the block wording counts as denied, so a User who
 * closed the picker is never told to change browser settings.
 */

export type ShareErrorKind = 'denied' | 'cancelled' | 'not-found' | 'unsupported' | 'failed';

export const SHARE_ERROR_MESSAGES: Readonly<Record<ShareErrorKind, string>> = {
  denied: 'Screen sharing is blocked. Allow it in your browser settings to share.',
  cancelled: 'Screen sharing was cancelled.',
  'not-found': 'There is no screen or window to share.',
  unsupported: 'This browser cannot share screens.',
  failed: 'Screen sharing could not start. Try again.',
};

/** `NotAllowedError` wording that means capture is blocked, not that the picker closed. */
const BLOCKED = /by system|permissions? policy|disallowed|blocked/i;

function field(error: unknown, key: 'name' | 'message'): string {
  if (typeof error !== 'object' || error === null) return '';
  const value = (error as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

/** Maps a rejection of the screen-share start to the kind of message to show. */
export function classifyShareError(error: unknown): ShareErrorKind {
  const name = field(error, 'name');
  switch (name) {
    case 'NotAllowedError':
      return BLOCKED.test(field(error, 'message')) ? 'denied' : 'cancelled';
    case 'SecurityError':
      return 'denied';
    case 'AbortError':
      return 'cancelled';
    case 'NotFoundError':
      return 'not-found';
    // `DeviceUnsupportedError` is LiveKit's own error when `getDisplayMedia` is missing.
    case 'NotSupportedError':
    case 'DeviceUnsupportedError':
      return 'unsupported';
    default:
      return 'failed';
  }
}

export const shareErrorMessage = (error: unknown): string =>
  SHARE_ERROR_MESSAGES[classifyShareError(error)];

/** The browser can capture a screen: `navigator.mediaDevices.getDisplayMedia` exists. */
export function displayMediaSupported(
  mediaDevices: { getDisplayMedia?: unknown } | undefined | null,
): boolean {
  return typeof mediaDevices?.getDisplayMedia === 'function';
}
