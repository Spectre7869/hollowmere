import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { fetchSettings as defaultFetchSettings, type FetchSettings } from '../admin/members-api';
import {
  COPIED_TEXT,
  COPY_BLOCKED_HINT,
  ROTATE_CONFIRM_TEXT,
  SpaceSettingsController,
  type ClipboardLike,
  type SettingsSenders,
  type SpaceSettingsSnapshot,
} from '../admin/space-settings';
import { WaxSealButton } from './WaxSealButton';

export const SETTINGS_LOADING_TEXT = 'Loading Space settings…';

export interface SpaceSettingsViewProps {
  snapshot: SpaceSettingsSnapshot;
  /** The read-only link field; the host selects it when the clipboard is blocked. */
  linkRef?: RefObject<HTMLInputElement | null>;
  onRetry(): void;
  onDraft(draft: string): void;
  onRename(): void;
  onCopy(): void;
  onAskRotate(): void;
  onCancelRotate(): void;
  /** The confirm button was pressed: send `admin:rotate-invite`. */
  onConfirmRotate(): void;
}

/**
 * The Space settings block (Req 40.7, 40.8): the name field with the 1-to-64 rule message,
 * the current Invite_Link as an absolute URL with a copy button, and "Generate fresh invite
 * link" behind a confirm step. Rename is the panel's one wax-seal button; everything else is
 * a secondary button. Escape inside the confirm step cancels it without closing the panel.
 */
export function SpaceSettingsView(props: SpaceSettingsViewProps) {
  const { snapshot: s, linkRef } = props;
  const id = useId();
  const nameId = `${id}-name`;
  const nameErrorId = `${id}-name-error`;
  const linkId = `${id}-link`;
  const hintId = `${id}-hint`;
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    props.onRename();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Escape' || !s.confirmingRotate) return;
    e.preventDefault();
    e.stopPropagation();
    props.onCancelRotate();
  };
  return (
    <section className="space-settings" aria-labelledby={`${id}-title`} onKeyDown={onKeyDown}>
      <h2 id={`${id}-title`} className="space-settings__title">
        Space settings
      </h2>
      {s.load === 'loading' && <p className="space-settings__info">{SETTINGS_LOADING_TEXT}</p>}
      {s.load === 'error' && (
        <div className="space-settings__error" role="alert">
          <p className="space-settings__info">{s.loadMessage}</p>
          <button
            type="button"
            className="haunted-button space-settings__button"
            data-action="settings-retry"
            onClick={props.onRetry}
          >
            Try again
          </button>
        </div>
      )}
      {s.load === 'ready' && (
        <>
          <form className="space-settings__name" onSubmit={onSubmit} noValidate>
            <label className="space-settings__label" htmlFor={nameId}>
              Space name
            </label>
            <div className="space-settings__row">
              <input
                id={nameId}
                className="haunted-form__input space-settings__input"
                type="text"
                value={s.draft}
                autoComplete="off"
                aria-invalid={s.nameError !== null}
                aria-describedby={s.nameError !== null ? nameErrorId : undefined}
                onChange={(e) => props.onDraft(e.target.value)}
              />
              <WaxSealButton type="submit" data-action="rename" disabled={s.renameBusy}>
                Rename
              </WaxSealButton>
            </div>
            {s.nameError !== null && (
              <p id={nameErrorId} className="haunted-form__error" role="alert">
                {s.nameError}
              </p>
            )}
            {s.renameNotice !== null && (
              <p
                className="space-settings__notice"
                data-tone={s.renameNotice.tone}
                role={s.renameNotice.tone === 'error' ? 'alert' : 'status'}
              >
                {s.renameNotice.text}
              </p>
            )}
          </form>
          <div className="space-settings__invite">
            <label className="space-settings__label" htmlFor={linkId}>
              Invite link
            </label>
            <div className="space-settings__row">
              <input
                id={linkId}
                ref={linkRef}
                className="haunted-form__input space-settings__input space-settings__link"
                type="text"
                readOnly
                value={s.inviteLink ?? ''}
                aria-describedby={s.copy === 'blocked' ? hintId : undefined}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="haunted-button space-settings__button"
                data-action="copy-link"
                data-copy={s.copy}
                onClick={props.onCopy}
              >
                {s.copy === 'copied' ? COPIED_TEXT : 'Copy'}
              </button>
            </div>
            <p className="visually-hidden" aria-live="polite">
              {s.copy === 'copied' ? 'Invite link copied' : ''}
            </p>
            {s.copy === 'blocked' && (
              <p id={hintId} className="space-settings__hint" role="status">
                {COPY_BLOCKED_HINT}
              </p>
            )}
            {!s.confirmingRotate && (
              <button
                type="button"
                className="haunted-button space-settings__button space-settings__rotate"
                data-action="rotate-invite"
                disabled={s.rotateBusy}
                onClick={props.onAskRotate}
              >
                Generate fresh invite link
              </button>
            )}
            {s.confirmingRotate && (
              <div
                className="space-settings__confirm"
                role="group"
                aria-label="Confirm fresh invite link"
                data-confirm="rotate"
              >
                <p className="space-settings__confirm-text">{ROTATE_CONFIRM_TEXT}</p>
                <button
                  type="button"
                  className="haunted-button space-settings__button"
                  data-action="confirm-rotate"
                  autoFocus
                  onClick={props.onConfirmRotate}
                >
                  Generate fresh link
                </button>
                <button
                  type="button"
                  className="haunted-button space-settings__button"
                  data-action="cancel-rotate"
                  onClick={props.onCancelRotate}
                >
                  Cancel
                </button>
              </div>
            )}
            {s.rotateNotice !== null && (
              <p
                className="space-settings__notice"
                data-tone={s.rotateNotice.tone}
                role={s.rotateNotice.tone === 'error' ? 'alert' : 'status'}
              >
                {s.rotateNotice.text}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** The browser clipboard, or null where the page has none (for example, insecure origins). */
export function browserClipboard(): ClipboardLike | null {
  if (typeof navigator === 'undefined') return null;
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard === undefined || typeof clipboard.writeText !== 'function') return null;
  return { writeText: (text) => clipboard.writeText(text) };
}

function pageOrigin(): string | null {
  return typeof window === 'undefined' ? null : window.location.origin;
}

/**
 * The settings block wired to its controller. The Members panel renders it only for Roles
 * holding `space.settings`; the server answers `GET /settings` and the admin messages only
 * for those Roles anyway (Req 40.10).
 */
export function SpaceSettingsBlock({
  spaceId,
  senders,
  fetchSettings = defaultFetchSettings,
  clipboard,
}: {
  spaceId: string;
  senders: SettingsSenders;
  fetchSettings?: FetchSettings;
  /** Defaults to the browser clipboard. */
  clipboard?: ClipboardLike | null;
}) {
  const [controller] = useState(
    () =>
      new SpaceSettingsController({
        spaceId,
        fetchSettings,
        senders,
        clipboard: clipboard === undefined ? browserClipboard() : clipboard,
        origin: pageOrigin(),
      }),
  );
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const linkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void controller.start();
    return () => controller.dispose();
  }, [controller]);

  // The fallback of Req 40.8: select the link so a manual copy takes one keystroke.
  useEffect(() => {
    if (snapshot.copy !== 'blocked') return;
    const input = linkRef.current;
    if (input === null) return;
    input.focus();
    input.select();
  }, [snapshot.copy]);

  return (
    <SpaceSettingsView
      snapshot={snapshot}
      linkRef={linkRef}
      onRetry={() => void controller.load()}
      onDraft={(draft) => controller.setDraft(draft)}
      onRename={() => void controller.rename()}
      onCopy={() => void controller.copy()}
      onAskRotate={() => controller.askRotate()}
      onCancelRotate={() => controller.cancelRotate()}
      onConfirmRotate={() => void controller.confirmRotate()}
    />
  );
}
