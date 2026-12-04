import { useEffect, useReducer, useRef, useState, type Ref } from 'react';
import type { ClientEvents, EventBus } from '../bus';
import { HauntedPanel } from './HauntedPanel';
import { useImageUrl } from './assets-context';
import {
  LINK_LOAD_TIMEOUT_MS,
  linkNewTabUrl,
  linkPanelReducer,
  linkTimeoutDelay,
  openLinkPanel,
  type LinkPanelState,
} from './link-panel-state';

export const LINK_PANEL_TITLE = 'Cursed Bookshelf';
export const LINK_LOADING_MESSAGE = 'Opening the page…';
export const LINK_BLOCKED_MESSAGE =
  'This page cannot be shown inside Hollowmere. Open it in a new tab instead.';
export const LINK_UNAVAILABLE_MESSAGE = 'This bookshelf link is unavailable.';
export const LINK_NEW_TAB_LABEL = 'Open in new tab';
export const LINK_CLOSE_LABEL = 'Close';

/**
 * Sandbox tokens for the embedded page (Req 24.4): scripts, forms, and popups so ordinary
 * sites work, and `allow-same-origin` so the page keeps its own origin (cookies, storage).
 * Scripts plus same-origin is safe only for other origins, so URLs on Hollowmere's origin
 * are never framed (see `openLinkPanel`). Not granted: top navigation, modals, downloads,
 * pointer lock, and popups escaping the sandbox. The frame gets no `allow` attribute, so
 * camera, microphone, and other powerful features are not delegated to it.
 */
export const LINK_FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-forms';

/** True when the app can read the frame's document, i.e. it is not the cross-origin page. */
function frameIsReadable(frame: HTMLIFrameElement): boolean {
  try {
    return frame.contentWindow?.location.href !== undefined;
  } catch {
    return false;
  }
}

/** The primary action: an anchor styled as the wax seal, so it opens a real new tab. */
function NewTabSeal({ url }: { url: string }) {
  const seal = useImageUrl('ui/wax-seal.png');
  return (
    <a className="wax-seal-button" href={url} target="_blank" rel="noopener noreferrer">
      <span
        aria-hidden="true"
        className="wax-seal-button__seal"
        style={seal === undefined ? undefined : { backgroundImage: seal }}
      />
      <span>{LINK_NEW_TAB_LABEL}</span>
    </a>
  );
}

/**
 * The Link_Panel's markup for one state (Req 24.1–24.5): the configured URL as header text,
 * the open-in-new-tab seal for every https URL, a secondary Close button, and the sandboxed
 * frame, the "cannot be shown" message, or the unavailable message.
 */
export function LinkPanelView({
  objectId,
  state,
  onClose,
  onFrameLoad,
  onFrameError,
  closeRef,
}: {
  objectId: string;
  state: LinkPanelState;
  onClose(): void;
  onFrameLoad?(frame: HTMLIFrameElement): void;
  onFrameError?(): void;
  closeRef?: Ref<HTMLButtonElement>;
}) {
  const titleId = `link-panel-title-${objectId}`;
  const newTabUrl = linkNewTabUrl(state);
  const framed = state.kind === 'loading' || state.kind === 'loaded';
  return (
    <div className="link-panel" role="dialog" aria-labelledby={titleId}>
      <HauntedPanel title={LINK_PANEL_TITLE} titleId={titleId}>
        <div className="link-panel__header">
          {newTabUrl !== null && (
            <p className="link-panel__url" title={newTabUrl}>
              {newTabUrl}
            </p>
          )}
          <div className="link-panel__actions">
            {newTabUrl !== null && <NewTabSeal url={newTabUrl} />}
            <button type="button" className="haunted-button" onClick={onClose} ref={closeRef}>
              {LINK_CLOSE_LABEL}
            </button>
          </div>
        </div>
        <div className="link-panel__body">
          {framed && (
            <iframe
              className="link-panel__frame"
              title={`Bookshelf page: ${state.url}`}
              src={state.url}
              sandbox={LINK_FRAME_SANDBOX}
              referrerPolicy="no-referrer"
              onLoad={(e) => onFrameLoad?.(e.currentTarget)}
              onError={() => onFrameError?.()}
            />
          )}
          {state.kind === 'loading' && (
            <p className="link-panel__message link-panel__message--loading" role="status">
              {LINK_LOADING_MESSAGE}
            </p>
          )}
          {state.kind === 'blocked' && (
            <p className="link-panel__message" role="alert">
              {LINK_BLOCKED_MESSAGE}
            </p>
          )}
          {state.kind === 'unavailable' && (
            <p className="link-panel__message" role="alert">
              {LINK_UNAVAILABLE_MESSAGE}
            </p>
          )}
        </div>
      </HauntedPanel>
    </div>
  );
}

/**
 * One open Link_Panel. Runs the state machine on the frame's events and a 10 s timer. It
 * never touches media or the SpaceRoom, so calls and mic/camera states stay as they were
 * (Req 24.6). The Close button gets focus on open so Escape and Tab work before the User
 * clicks into the page.
 */
export function LinkPanel({
  objectId,
  url,
  onClose,
  now = () => performance.now(),
  appOrigin = window.location.origin,
}: {
  objectId: string;
  /** The bookshelf's `url` property, undefined when missing. */
  url: string | undefined;
  onClose(): void;
  now?: () => number;
  appOrigin?: string | null;
}) {
  // The clock is read through a ref so a new `now` each render does not re-arm the timer.
  const clock = useRef(now);
  clock.current = now;
  const [state, dispatch] = useReducer(linkPanelReducer, undefined, () =>
    openLinkPanel(url, now(), appOrigin),
  );
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);
  useEffect(() => {
    const delay = linkTimeoutDelay(state, clock.current());
    if (delay === null || state.kind !== 'loading') return;
    const deadline = state.openedAt + LINK_LOAD_TIMEOUT_MS;
    // A timer can fire a hair before the clock reaches the deadline; it is the deadline.
    const timer = setTimeout(
      () => dispatch({ type: 'tick', at: Math.max(clock.current(), deadline) }),
      delay,
    );
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <LinkPanelView
      objectId={objectId}
      state={state}
      onClose={onClose}
      closeRef={closeRef}
      onFrameLoad={(frame) =>
        dispatch({ type: 'load', at: clock.current(), readable: frameIsReadable(frame) })
      }
      onFrameError={() => dispatch({ type: 'error', at: clock.current() })}
    />
  );
}

/** The bookshelf whose Link_Panel is open. */
interface OpenBookshelf {
  objectId: string;
  url: string | undefined;
}

/**
 * Shows the Link_Panel for `interact:open` on a bookshelf and unmounts it on
 * `interact:close` for that object. The Close button emits `interact:close`; the World
 * scene then takes keyboard focus back (Req 23.5).
 */
export function LinkPanelHost({ bus }: { bus: EventBus<ClientEvents> }) {
  const [open, setOpen] = useState<OpenBookshelf | null>(null);
  useEffect(() => {
    const offOpen = bus.on('interact:open', ({ objectId, type, properties }) => {
      if (type === 'bookshelf') setOpen({ objectId, url: properties['url'] });
    });
    const offClose = bus.on('interact:close', ({ objectId }) => {
      setOpen((current) => (current?.objectId === objectId ? null : current));
    });
    return () => {
      offOpen();
      offClose();
    };
  }, [bus]);
  if (open === null) return null;
  return (
    <LinkPanel
      key={open.objectId}
      objectId={open.objectId}
      url={open.url}
      onClose={() => bus.emit('interact:close', { objectId: open.objectId })}
    />
  );
}
