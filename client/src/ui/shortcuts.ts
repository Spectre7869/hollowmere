/**
 * Keyboard shortcuts (Req 61.3, 61.4). "?" opens the shortcuts card, C toggles Chat, P
 * toggles People, and comma toggles Settings, while no text field has focus. Keys 1–6
 * (the World reactions) are handled by `reaction-keys.ts`; movement and X by the World.
 */
import { isTextInputFocused, type FocusTarget } from '../game/text-focus';

export type ShortcutAction = 'help' | 'chat' | 'people' | 'settings';

/** The parts of a keyboard event the shortcuts read. */
export interface ShortcutKeyEvent {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
  defaultPrevented?: boolean;
}

const ACTIONS: Readonly<Record<string, ShortcutAction>> = {
  '?': 'help',
  c: 'chat',
  C: 'chat',
  p: 'people',
  P: 'people',
  ',': 'settings',
};

/** The action a key press means, or null. Shift is allowed, since "?" needs it. */
export function shortcutFor(
  e: ShortcutKeyEvent,
  focused: FocusTarget | null | undefined,
): ShortcutAction | null {
  if (e.ctrlKey === true || e.altKey === true || e.metaKey === true) return null;
  if (e.repeat === true || e.defaultPrevented === true) return null;
  if (isTextInputFocused(focused)) return null;
  return Object.prototype.hasOwnProperty.call(ACTIONS, e.key) ? ACTIONS[e.key]! : null;
}

/** Every keyboard shortcut, as the card lists them (Req 61.3). */
export const SHORTCUT_LIST: readonly { keys: string; does: string }[] = [
  { keys: 'W A S D or arrow keys', does: 'Move' },
  { keys: 'X', does: 'Use the glowing object you face' },
  { keys: '1 – 6', does: 'Send a reaction: heart, thumbs-up, laugh, clap, party, ghost' },
  { keys: 'C', does: 'Open or close Chat' },
  { keys: 'P', does: 'Open or close People' },
  { keys: ',', does: 'Open or close Settings' },
  { keys: '?', does: 'Show these shortcuts' },
  { keys: 'Esc', does: 'Close a panel' },
];
