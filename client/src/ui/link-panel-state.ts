import { validateBookshelfUrl } from '@hollowmere/shared';

/**
 * The Link_Panel's frame state (Req 24.1, 24.3, 24.5) as a pure state machine with explicit
 * timestamps (ms, from one monotonic clock such as `performance.now()`).
 *
 * - `unavailable`: the configured URL fails `validateBookshelfUrl`. No page loads and there
 *   is no open-in-new-tab action (Req 24.5).
 * - `loading`: the sandboxed frame is loading the URL. It becomes `loaded` on the frame's
 *   `load` event, or `blocked` on refusal, an error, or the 10 s timeout (Req 24.3).
 * - `loaded`: the page finished loading inside the 10 s window.
 * - `blocked`: the frame is replaced by the "cannot be shown" message; the open-in-new-tab
 *   action stays (Req 24.2, 24.3).
 *
 * `loaded` and `blocked` are final: later events change nothing.
 *
 * Detection limits: a page that refuses framing (X-Frame-Options or CSP `frame-ancestors`)
 * cannot be detected reliably from a cross-origin parent. The browser does not fire `error`
 * on the frame and often fires `load` with its own error page, which looks like a loaded
 * page. What the panel can detect:
 * - A frame whose document is readable by the app after `load` is not showing the
 *   (cross-origin) target page. Browsers that refuse a frame by leaving it on `about:blank`
 *   land here, so that `load` counts as a refusal (`readable: true`).
 * - The frame's `error` event, where a browser fires one.
 * - No `load` within 10 s of opening.
 * Every other refusal shows the browser's own error page in the frame, which is why the
 * open-in-new-tab action is always visible for an https URL.
 */

/** A page must finish loading within this many ms of the panel opening (Req 24.3). */
export const LINK_LOAD_TIMEOUT_MS = 10_000;

export type LinkBlockedReason = 'refused' | 'error' | 'timeout' | 'same-origin';

export type LinkPanelState =
  | { kind: 'unavailable' }
  | { kind: 'loading'; url: string; openedAt: number }
  | { kind: 'loaded'; url: string }
  | { kind: 'blocked'; url: string; reason: LinkBlockedReason };

export type LinkPanelEvent =
  /** The frame fired `load`; `readable` is true when the app could read its document. */
  | { type: 'load'; at: number; readable: boolean }
  /** The frame fired `error`. */
  | { type: 'error'; at: number }
  /** The timeout timer fired, or any clock check. */
  | { type: 'tick'; at: number };

/** The origin of an absolute URL, or null when the browser's URL parser rejects it. */
function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * The state when the panel opens at `openedAt` for a bookshelf whose `url` property is
 * `configured` (undefined when the property is missing).
 *
 * A valid URL on the app's own origin (`appOrigin`) is never framed: the sandbox allows
 * scripts and same-origin access so ordinary sites work, and a same-origin page with both
 * could remove its own sandbox and reach into Hollowmere. It shows "cannot be shown" with
 * the open-in-new-tab action instead. A URL the browser cannot parse is shown the same way.
 */
export function openLinkPanel(
  configured: string | undefined,
  openedAt: number,
  appOrigin: string | null,
): LinkPanelState {
  const valid = validateBookshelfUrl(configured ?? '');
  if (!valid.ok) return { kind: 'unavailable' };
  const url = valid.value;
  const origin = originOf(url);
  if (origin === null) return { kind: 'blocked', url, reason: 'error' };
  if (appOrigin !== null && origin === appOrigin) {
    return { kind: 'blocked', url, reason: 'same-origin' };
  }
  return { kind: 'loading', url, openedAt };
}

/** True once `at` is outside the 10 s load window that started at `openedAt`. */
function timedOut(openedAt: number, at: number): boolean {
  return at - openedAt >= LINK_LOAD_TIMEOUT_MS;
}

/**
 * Applies one frame or clock event. A `load` counts only while `at` is less than 10 s after
 * opening; at or past 10 s the page did not finish in time, so the panel shows the fallback
 * even if the timer has not fired yet. Returns the same object when nothing changes.
 */
export function linkPanelReducer(state: LinkPanelState, event: LinkPanelEvent): LinkPanelState {
  if (state.kind !== 'loading') return state;
  const { url, openedAt } = state;
  if (timedOut(openedAt, event.at)) return { kind: 'blocked', url, reason: 'timeout' };
  switch (event.type) {
    case 'load':
      return event.readable ? { kind: 'blocked', url, reason: 'refused' } : { kind: 'loaded', url };
    case 'error':
      return { kind: 'blocked', url, reason: 'error' };
    case 'tick':
      return state;
  }
}

/** Ms from `now` until the load timeout, or null when no timer is needed. */
export function linkTimeoutDelay(state: LinkPanelState, now: number): number | null {
  if (state.kind !== 'loading') return null;
  return Math.max(0, state.openedAt + LINK_LOAD_TIMEOUT_MS - now);
}

/** The URL the open-in-new-tab action opens, or null when it is hidden (Req 24.2, 24.5). */
export function linkNewTabUrl(state: LinkPanelState): string | null {
  return state.kind === 'unavailable' ? null : state.url;
}
