/**
 * Number keys 1–6 send the World reaction at that position of `REACTION_ICONS` (Req 47.2).
 * While a text field has focus the keys are text, so nothing is sent; keys held with Ctrl,
 * Alt, Meta, or Shift, and auto-repeats, are left alone too.
 */
import { REACTION_ICONS, type ReactionIcon } from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';
import { isTextInputFocused, type FocusTarget } from '../game/text-focus';

/** The parts of a keyboard event the handler reads. */
export interface ReactionKeyEvent {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  defaultPrevented?: boolean;
}

/** The Reaction a key press sends, or null when it sends none. */
export function reactionForKey(
  e: ReactionKeyEvent,
  focused: FocusTarget | null | undefined,
): ReactionIcon | null {
  if (e.ctrlKey === true || e.altKey === true || e.metaKey === true || e.shiftKey === true) {
    return null;
  }
  if (e.repeat === true || e.defaultPrevented === true) return null;
  if (!/^[1-6]$/.test(e.key)) return null;
  if (isTextInputFocused(focused)) return null;
  return REACTION_ICONS[Number(e.key) - 1] ?? null;
}

/** Where the handler listens and reads focus; a Document fits. */
export interface ReactionKeyTarget {
  addEventListener(type: 'keydown', listener: (e: KeyboardEvent) => void): void;
  removeEventListener(type: 'keydown', listener: (e: KeyboardEvent) => void): void;
  readonly activeElement: FocusTarget | null;
}

/** Listens for keys 1–6 on `target` and emits `reaction:send`. Returns the detach function. */
export function attachReactionKeys(
  bus: EventBus<ClientEvents>,
  target: ReactionKeyTarget,
): Unsubscribe {
  const onKey = (e: KeyboardEvent) => {
    const icon = reactionForKey(e, target.activeElement);
    if (icon === null) return;
    e.preventDefault();
    bus.emit('reaction:send', { icon });
  };
  target.addEventListener('keydown', onKey);
  return () => target.removeEventListener('keydown', onKey);
}
