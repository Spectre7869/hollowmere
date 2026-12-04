/**
 * Pure keyboard model of the reaction picker (Req 47.1, 47.9, 27.8): the six Reactions in
 * `REACTION_ICONS` order, one active option, arrow keys (with wrap), Home, and End to move,
 * Enter or Space to send the active Reaction and close, and Escape to close.
 */
import { REACTION_ICONS, type ReactionIcon } from '@hollowmere/shared';

/** The labels shown for each Reaction. */
export const REACTION_LABELS: Readonly<Record<ReactionIcon, string>> = Object.freeze({
  heart: 'Heart',
  'thumbs-up': 'Thumbs up',
  laugh: 'Laugh',
  clap: 'Clap',
  party: 'Party',
  ghost: 'Ghost',
});

export interface PickerOption {
  icon: ReactionIcon;
  label: string;
  /** The number key that sends it from the World (Req 47.2). */
  key: string;
}

/** The picker's options, in the fixed order of Req 47.1. */
export function pickerOptions(): PickerOption[] {
  return REACTION_ICONS.map((icon, i) => ({
    icon,
    label: REACTION_LABELS[icon],
    key: String(i + 1),
  }));
}

export interface PickerState {
  open: boolean;
  /** Index of the active option in `REACTION_ICONS`. */
  active: number;
}

export const CLOSED_PICKER: PickerState = { open: false, active: 0 };

export type PickerAction =
  | { type: 'toggle' }
  | { type: 'close' }
  | { type: 'send'; index: number }
  | { type: 'key'; key: string };

export interface PickerStep {
  state: PickerState;
  /** The Reaction to send, when this step sends one. */
  send: ReactionIcon | null;
  /** True when the key was handled by the picker (the caller prevents its default). */
  handled: boolean;
}

const COUNT = REACTION_ICONS.length;

/** Applies one action. A closed picker ignores keys. */
export function pickerStep(state: PickerState, action: PickerAction): PickerStep {
  const same = (handled: boolean): PickerStep => ({ state, send: null, handled });
  switch (action.type) {
    case 'toggle':
      return {
        state: state.open ? CLOSED_PICKER : { open: true, active: 0 },
        send: null,
        handled: true,
      };
    case 'close':
      return { state: CLOSED_PICKER, send: null, handled: state.open };
    case 'send': {
      const icon = REACTION_ICONS[action.index];
      if (!state.open || icon === undefined) return same(false);
      return { state: CLOSED_PICKER, send: icon, handled: true };
    }
    case 'key': {
      if (!state.open) return same(false);
      const move = (active: number): PickerStep => ({
        state: { open: true, active },
        send: null,
        handled: true,
      });
      switch (action.key) {
        case 'ArrowRight':
        case 'ArrowDown':
          return move((state.active + 1) % COUNT);
        case 'ArrowLeft':
        case 'ArrowUp':
          return move((state.active + COUNT - 1) % COUNT);
        case 'Home':
          return move(0);
        case 'End':
          return move(COUNT - 1);
        case 'Enter':
        case ' ':
          return pickerStep(state, { type: 'send', index: state.active });
        case 'Escape':
          return { state: CLOSED_PICKER, send: null, handled: true };
        default:
          return same(false);
      }
    }
  }
}
