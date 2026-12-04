import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { ReactionIcon } from '@hollowmere/shared';
import type { ClientEvents, EventBus } from '../bus';
import { useImageUrl } from './assets-context';
import {
  CLOSED_PICKER,
  pickerOptions,
  pickerStep,
  type PickerAction,
  type PickerOption,
  type PickerState,
} from './reaction-picker-state';

export const REACTION_PICKER_LABEL = 'Reactions';

function GlyphIcon({ path }: { path: string }) {
  const url = useImageUrl(path);
  return (
    <span
      aria-hidden="true"
      className="glyph-icon"
      style={url === undefined ? undefined : { backgroundImage: url }}
    />
  );
}

function OptionButton({
  option,
  index,
  active,
  buttonRef,
  onSend,
}: {
  option: PickerOption;
  index: number;
  active: boolean;
  buttonRef(el: HTMLButtonElement | null): void;
  onSend(index: number): void;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="menuitem"
      className="haunted-button reaction-picker__option"
      data-icon={option.icon}
      tabIndex={active ? 0 : -1}
      aria-label={`Send ${option.label} reaction`}
      title={`${option.label} (${option.key})`}
      onClick={() => onSend(index)}
    >
      <GlyphIcon path={`icons/reactions/${option.icon}.png`} />
    </button>
  );
}

/**
 * The reaction picker view (Req 47.1, 47.9): a trigger with the `reaction-add` glyph and,
 * while open, the six Reactions in order. Keys go through `pickerStep`.
 */
export function ReactionPickerView({
  state,
  dispatch,
}: {
  state: PickerState;
  dispatch(action: PickerAction): void;
}) {
  const menuId = `${useId()}-reactions`;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const wasOpen = useRef(state.open);
  // A tap elsewhere closes the tray without pulling focus back from what was tapped.
  const keepFocus = useRef(false);
  const latestDispatch = useRef(dispatch);
  latestDispatch.current = dispatch;
  const options = pickerOptions();
  useEffect(() => {
    if (state.open) optionRefs.current[state.active]?.focus();
    else if (wasOpen.current && !keepFocus.current) triggerRef.current?.focus();
    keepFocus.current = false;
    wasOpen.current = state.open;
  }, [state.open, state.active]);
  // While open, a press anywhere outside the tray and its trigger closes it (Req 57.8).
  useEffect(() => {
    if (!state.open) return;
    const onPress = (e: Event) => {
      const root = rootRef.current;
      const inside = root !== null && e.target instanceof Node && root.contains(e.target);
      if (!inside) keepFocus.current = true;
      latestDispatch.current({ type: 'press', inside });
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [state.open]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!state.open) return;
    const key = e.key;
    if (
      ![
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Home',
        'End',
        'Enter',
        ' ',
        'Escape',
      ].includes(key)
    ) {
      return;
    }
    // Handled here, so the World (Escape cancels Locate) and the letters do not also act.
    e.preventDefault();
    e.stopPropagation();
    dispatch({ type: 'key', key });
  };
  return (
    <div ref={rootRef} className="reaction-picker" onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="haunted-button media-controls__toggle reaction-picker__trigger"
        aria-label={REACTION_PICKER_LABEL}
        title={REACTION_PICKER_LABEL}
        aria-haspopup="menu"
        aria-expanded={state.open}
        aria-controls={state.open ? menuId : undefined}
        onClick={() => dispatch({ type: 'toggle' })}
      >
        <GlyphIcon path="icons/reaction-add.png" />
      </button>
      {state.open && (
        <div
          id={menuId}
          className="reaction-picker__menu"
          role="menu"
          aria-orientation="horizontal"
          aria-label="Send a reaction"
        >
          {options.map((option, i) => (
            <OptionButton
              key={option.icon}
              option={option}
              index={i}
              active={i === state.active}
              buttonRef={(el) => {
                optionRefs.current[i] = el;
              }}
              onSend={(index) => dispatch({ type: 'send', index })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The reaction picker in the World chrome, sending `reaction:send` on the bus (Req 47.1).
 * The tray closes once any Reaction is sent, including with the number keys (Req 57.8).
 */
export function ReactionPicker({ bus }: { bus: EventBus<ClientEvents> }) {
  const [state, setState] = useState<PickerState>(CLOSED_PICKER);
  useEffect(
    () => bus.on('reaction:send', () => setState((s) => (s.open ? CLOSED_PICKER : s))),
    [bus],
  );
  const dispatch = (action: PickerAction) => {
    const step = pickerStep(state, action);
    setState(step.state);
    const icon: ReactionIcon | null = step.send;
    if (icon !== null) bus.emit('reaction:send', { icon });
  };
  return <ReactionPickerView state={state} dispatch={dispatch} />;
}
