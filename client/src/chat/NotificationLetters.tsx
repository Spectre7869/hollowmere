import { useEffect, useSyncExternalStore, type KeyboardEvent } from 'react';
import {
  NOTIFICATION_MAX_VISIBLE,
  type AppNotification,
  type TrickOrTreatChoice,
} from '@hollowmere/shared';
import { getTouchOnly } from '../mode';
import { useImageUrl } from '../ui/assets-context';
import type { ChatCenterSnapshot } from './chat-center';

/** The line under the sender's name on a DM letter (Req 20.6). */
export function dmLetterCountText(unread: number): string {
  return `${unread} unread direct ${unread === 1 ? 'message' : 'messages'}`;
}

/** Touch-only devices show at most this many letters; the rest stay queued (Req 58.5). */
export const TOUCH_MAX_LETTERS = 2;

/** How many letters to draw on this device (Req 31.8, 58.5). */
export function maxLetters(touchOnly: boolean): number {
  return touchOnly ? TOUCH_MAX_LETTERS : NOTIFICATION_MAX_VISIBLE;
}

/** The Ring_Letter's buttons (Req 46.2). */
export const RING_GO_LABEL = 'Go';
export const RING_DISMISS_LABEL = 'Dismiss';
/** The Knock letter's primary button (Req 58.10). */
export const KNOCK_LETTER_LABEL = 'Knock';
/** The two answers on a Knock letter inside the room (Req 59.6). */
export const TREAT_LABEL = 'Treat';
export const TRICK_LABEL = 'Trick';

/**
 * The Knock letter inside the knocked room (Req 45.3, 59.6): the knock text and two
 * buttons, Treat and Trick, that answer the knocker. Escape on either dismisses it.
 */
function TrickOrTreatLetter({
  n,
  seal,
  onAnswer,
  onKeyDown,
}: {
  n: AppNotification;
  seal: string | undefined;
  onAnswer(id: string, choice: TrickOrTreatChoice): void;
  onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void;
}) {
  return (
    <li className="notice-letter__item">
      <div
        className="notice-letter notice-letter--ring"
        role="group"
        aria-label={n.text}
        data-notification-id={n.id}
        data-kind={n.kind}
      >
        <span
          aria-hidden="true"
          className="notice-letter__seal"
          style={seal === undefined ? undefined : { backgroundImage: seal }}
        />
        <span className="notice-letter__text">
          <span>{n.text}</span>
          <span className="notice-letter__actions">
            <button
              type="button"
              className="haunted-button"
              data-action="treat"
              onClick={() => onAnswer(n.id, 'treat')}
              onKeyDown={onKeyDown}
            >
              {TREAT_LABEL}
            </button>
            <button
              type="button"
              className="haunted-button"
              data-action="trick"
              onClick={() => onAnswer(n.id, 'trick')}
              onKeyDown={onKeyDown}
            >
              {TRICK_LABEL}
            </button>
          </span>
        </span>
      </div>
    </li>
  );
}

/**
 * A Ring_Letter (Req 46.2): the invitation text, a "Go" wax seal (the letter's one primary
 * button), and a dismiss control. Escape on either button dismisses it.
 */
function RingLetter({
  n,
  seal,
  label = RING_GO_LABEL,
  action = 'go',
  onGo,
  onDismiss,
  onKeyDown,
}: {
  n: AppNotification;
  seal: string | undefined;
  /** The primary button: "Go" on a Ring_Letter, "Knock" on a Knock letter (Req 58.10). */
  label?: string;
  action?: 'go' | 'knock';
  onGo(id: string): void;
  onDismiss(id: string): void;
  onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void;
}) {
  return (
    <li className="notice-letter__item">
      <div
        className="notice-letter notice-letter--ring"
        role="group"
        aria-label={n.text}
        data-notification-id={n.id}
        data-kind={n.kind}
      >
        <span
          aria-hidden="true"
          className="notice-letter__seal"
          style={seal === undefined ? undefined : { backgroundImage: seal }}
        />
        <span className="notice-letter__text">
          <span>{n.text}</span>
          <span className="notice-letter__actions">
            <button
              type="button"
              className="wax-seal-button"
              data-action={action}
              onClick={() => onGo(n.id)}
              onKeyDown={onKeyDown}
            >
              {label}
            </button>
            <button
              type="button"
              className="haunted-button"
              data-action="dismiss"
              onClick={() => onDismiss(n.id)}
              onKeyDown={onKeyDown}
            >
              {RING_DISMISS_LABEL}
            </button>
          </span>
        </span>
      </div>
    </li>
  );
}

function Letter({
  n,
  onActivate,
  onDismiss,
  onGo,
  onAnswer,
}: {
  n: AppNotification;
  onActivate(id: string): void;
  onDismiss(id: string): void;
  onGo(id: string): void;
  onAnswer(id: string, choice: TrickOrTreatChoice): void;
}) {
  const letter = useImageUrl('ui/letter.png');
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    onDismiss(n.id);
  };
  if (n.kind === 'trickortreat') {
    return <TrickOrTreatLetter n={n} seal={letter} onAnswer={onAnswer} onKeyDown={onKeyDown} />;
  }
  if (n.kind === 'ring') {
    return (
      <RingLetter n={n} seal={letter} onGo={onGo} onDismiss={onDismiss} onKeyDown={onKeyDown} />
    );
  }
  // A Knock letter has the same shape, with "Knock" as its one primary button (Req 58.10).
  if (n.kind === 'knock') {
    return (
      <RingLetter
        n={n}
        seal={letter}
        label={KNOCK_LETTER_LABEL}
        action="knock"
        onGo={onGo}
        onDismiss={onDismiss}
        onKeyDown={onKeyDown}
      />
    );
  }
  // A letter kind this client does not know is not drawn.
  if (n.kind !== 'dm' && n.kind !== 'generic') return null;
  const dm = n.kind === 'dm';
  const unread = n.unread ?? 1;
  return (
    <li className="notice-letter__item">
      <button
        type="button"
        className="notice-letter"
        data-notification-id={n.id}
        data-kind={n.kind}
        aria-label={
          dm
            ? `Letter from ${n.senderName ?? ''}: ${dmLetterCountText(unread)}. Open the conversation.`
            : `${n.text}. Dismiss.`
        }
        onClick={() => onActivate(n.id)}
        onKeyDown={onKeyDown}
      >
        <span
          aria-hidden="true"
          className="notice-letter__seal"
          style={letter === undefined ? undefined : { backgroundImage: letter }}
        />
        <span className="notice-letter__text" aria-hidden="true">
          {dm ? (
            <>
              <span className="notice-letter__sender">{n.senderName}</span>
              <span className="notice-letter__count">{dmLetterCountText(unread)}</span>
            </>
          ) : (
            n.text
          )}
        </span>
      </button>
    </li>
  );
}

/**
 * The on-screen wax-sealed letters, at most 3 (Req 31.8–31.12). Clicking a letter
 * activates it (a DM letter opens its conversation, Req 20.7); Escape on a focused letter
 * dismisses it, and Escape elsewhere (when nothing else handled it) dismisses the oldest letter.
 * A Ring_Letter has its own "Go" and dismiss buttons instead (Req 46.2); a letter of an
 * unknown kind is not drawn.
 */
export function NotificationLettersView({
  visible,
  onActivate,
  onDismiss,
  onGo = () => undefined,
  onAnswer = () => undefined,
  max = NOTIFICATION_MAX_VISIBLE,
}: {
  visible: readonly AppNotification[];
  /** Draw at most this many of `visible`, oldest first (Req 58.5). */
  max?: number;
  onActivate(id: string): void;
  onDismiss(id: string): void;
  /** "Go" on a Ring_Letter (Req 46.6). */
  onGo?(id: string): void;
  /** "Treat" or "Trick" on a Knock letter inside the room (Req 59.6). */
  onAnswer?(id: string, choice: TrickOrTreatChoice): void;
}) {
  return (
    <ul className="notice-letters" aria-label="Notifications" aria-live="polite">
      {visible.slice(0, max).map((n) => (
        <Letter
          key={n.id}
          n={n}
          onActivate={onActivate}
          onDismiss={onDismiss}
          onGo={onGo}
          onAnswer={onAnswer}
        />
      ))}
    </ul>
  );
}

export function NotificationLetters({
  center,
}: {
  center: {
    subscribe(listener: () => void): () => void;
    getSnapshot(): ChatCenterSnapshot;
    activateNotification(id: string): void;
    dismissNotification(id: string): void;
    goNotification(id: string): void;
    trickOrTreatNotification(id: string, choice: TrickOrTreatChoice): void;
  };
}) {
  const snapshot = useSyncExternalStore(center.subscribe, center.getSnapshot, center.getSnapshot);
  const oldestId = snapshot.notifications.visible[0]?.id;
  useEffect(() => {
    if (oldestId === undefined) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      center.dismissNotification(oldestId);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [center, oldestId]);
  return (
    <NotificationLettersView
      visible={snapshot.notifications.visible}
      onActivate={(id) => center.activateNotification(id)}
      onDismiss={(id) => center.dismissNotification(id)}
      onGo={(id) => center.goNotification(id)}
      onAnswer={(id, choice) => center.trickOrTreatNotification(id, choice)}
      max={maxLetters(getTouchOnly())}
    />
  );
}
