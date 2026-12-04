import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getTouchOnly } from '../mode';
import type { ViewSetting } from '../game/camera';
import {
  clientSettings,
  ghostBuddy,
  joystickSize,
  viewSetting,
  type ChoiceSettingStore,
  type GhostBuddySetting,
  type JoystickSize,
  movementSetting,
  type MovementSetting,
  type MovementSettingStore,
  type SettingsStore,
} from '../settings';
import { HauntedPanel } from './HauntedPanel';
import { useDismiss } from './use-dismiss';
import { tutorial, type TutorialStore } from './tutorial-state';
import { videoPosition, type VideoPositionStore } from './video-position';
import { useImageUrl } from './assets-context';

export const SETTINGS_PANEL_TITLE = 'Settings';
export const LIGHTS_ON_LABEL = 'Lights On Mode';
export const LIGHTS_ON_HINT = 'Calmer view: less darkness, fog, flicker, and sudden effects.';

/** Lights_On_Mode as a store-backed boolean; changes apply at once, with no reload. */
export function useLightsOn(store: SettingsStore = clientSettings): boolean {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot).lightsOnMode;
}

/** The Lights On Mode switch, shared by the settings panel and the arrival screens. */
export function LightsOnSwitch({
  store = clientSettings,
  switchRef,
}: {
  store?: SettingsStore;
  switchRef?: React.Ref<HTMLButtonElement>;
}) {
  const on = useLightsOn(store);
  const hintId = useId();
  return (
    <span className="settings-switch">
      <button
        type="button"
        role="switch"
        className="haunted-button settings-switch__button"
        aria-checked={on}
        aria-describedby={hintId}
        ref={switchRef}
        onClick={() => store.update({ lightsOnMode: !on })}
      >
        {LIGHTS_ON_LABEL}: {on ? 'On' : 'Off'}
      </button>
      <span id={hintId} className="settings-switch__hint">
        {LIGHTS_ON_HINT}
      </span>
    </span>
  );
}

/** The light-bulb glyph of the arrival Lights On button (no image asset needed). */
export const LIGHT_BULB_GLYPH = '💡';

/** The Lights On button's name, which says the current state (Req 62.5). */
export function lightsOnIconLabel(on: boolean): string {
  return `${LIGHTS_ON_LABEL}: ${on ? 'On' : 'Off'}`;
}

/**
 * The arrival screens' Lights On control (Req 62.5): a 44x44 light-bulb button in the page's
 * top-right corner that toggles Lights_On_Mode, lit while it is on.
 */
export function LightsOnIconButton({ store = clientSettings }: { store?: SettingsStore }) {
  const on = useLightsOn(store);
  const label = lightsOnIconLabel(on);
  return (
    <button
      type="button"
      className="haunted-button lights-on-icon"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => store.update({ lightsOnMode: !on })}
    >
      <span aria-hidden="true">{LIGHT_BULB_GLYPH}</span>
    </button>
  );
}

/** One labeled row in the settings panel. Other settings (sound toggles) add rows. */
export function SettingsRow({ children }: { children: ReactNode }) {
  return <li className="settings-panel__row">{children}</li>;
}

/** One option of a settings choice. */
export interface SettingsOption<T extends string> {
  value: T;
  label: string;
}

/** The store shape a settings choice reads and writes. */
export interface ChoiceStore<T extends string> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  set(value: T): void;
}

/**
 * A labeled choice of options as a radio group of haunted buttons, the checked one lit
 * like an "On" switch. Used for View (Req 58.6), Movement (Req 62.1), and the Joystick size.
 */
export function SettingsChoice<T extends string>({
  label,
  options,
  store,
}: {
  label: string;
  options: readonly SettingsOption<T>[];
  store: ChoiceStore<T>;
}) {
  const value = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const labelId = useId();
  return (
    <SettingsRow>
      <span className="settings-switch">
        <span id={labelId} className="settings-choice__label">
          {label}
        </span>
        <span className="settings-choice" role="radiogroup" aria-labelledby={labelId}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              className="haunted-button settings-switch__button"
              data-value={option.value}
              aria-checked={value === option.value}
              onClick={() => store.set(option.value)}
            >
              {option.label}
            </button>
          ))}
        </span>
      </span>
    </SettingsRow>
  );
}

export const VIEW_LABEL = 'View';
const VIEW_OPTIONS: readonly SettingsOption<ViewSetting>[] = [
  { value: 'near', label: 'Near' },
  { value: 'medium', label: 'Medium' },
  { value: 'far', label: 'Far' },
];

/** "View: Near / Medium / Far" (Req 60.6): further views show more of the World. */
export function ViewSettingRow({
  store = viewSetting,
}: {
  store?: ChoiceSettingStore<ViewSetting>;
}) {
  return <SettingsChoice label={VIEW_LABEL} options={VIEW_OPTIONS} store={store} />;
}

export const MOVEMENT_LABEL = 'Movement';
export const JOYSTICK_SIZE_LABEL = 'Joystick size';
const MOVEMENT_OPTIONS: readonly SettingsOption<MovementSetting>[] = [
  { value: 'joystick', label: 'Joystick' },
  { value: 'tap', label: 'Tap to move' },
];
const JOYSTICK_SIZE_OPTIONS: readonly SettingsOption<JoystickSize>[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

/**
 * "Movement: Joystick / Tap to move" and "Joystick size" (Req 62.1, 60.5), shown only on
 * touch-only devices. One movement mode is on at a time; both apply at once and are saved.
 */
export function MovementSettingRows({
  store = movementSetting,
  size = joystickSize,
  touchOnly = getTouchOnly(),
}: {
  store?: MovementSettingStore;
  size?: ChoiceSettingStore<JoystickSize>;
  touchOnly?: boolean;
}) {
  if (!touchOnly) return null;
  return (
    <>
      <SettingsChoice label={MOVEMENT_LABEL} options={MOVEMENT_OPTIONS} store={store} />
      <SettingsChoice label={JOYSTICK_SIZE_LABEL} options={JOYSTICK_SIZE_OPTIONS} store={size} />
    </>
  );
}

export const DISPLAY_GROUP_TITLE = 'Display';
export const MOVEMENT_GROUP_TITLE = 'Movement';
export const SOUND_GROUP_TITLE = 'Sound';
export const HELP_GROUP_TITLE = 'Help';
export const SHOW_TUTORIAL_LABEL = 'Show tutorial again';

/** A group of settings rows under a small heading (Req 58.12). */
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <li className="settings-group" data-group={title}>
      <h2 id={titleId} className="settings-group__title">
        {title}
      </h2>
      <ul className="settings-panel__list" aria-labelledby={titleId}>
        {children}
      </ul>
    </li>
  );
}

/** The Movement group (Req 58.12, 62.1): the movement rows, on touch-only devices only. */
export function MovementSettingsGroup({ touchOnly = getTouchOnly() }: { touchOnly?: boolean }) {
  if (!touchOnly) return null;
  return (
    <SettingsGroup title={MOVEMENT_GROUP_TITLE}>
      <MovementSettingRows touchOnly />
    </SettingsGroup>
  );
}

export const GHOST_BUDDY_LABEL = 'Ghost buddy';
export const GHOST_BUDDY_HINT = 'Find every candy and a little ghost follows you.';

/** "Ghost buddy: On / Off" (Req 61.6), in the Display group. */
export function GhostBuddyRow({
  store = ghostBuddy,
}: {
  store?: ChoiceSettingStore<GhostBuddySetting>;
}) {
  const value = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const hintId = useId();
  const on = value === 'on';
  return (
    <SettingsRow>
      <span className="settings-switch">
        <button
          type="button"
          role="switch"
          className="haunted-button settings-switch__button"
          data-setting="ghost-buddy"
          aria-checked={on}
          aria-describedby={hintId}
          onClick={() => store.set(on ? 'off' : 'on')}
        >
          {GHOST_BUDDY_LABEL}: {on ? 'On' : 'Off'}
        </button>
        <span id={hintId} className="settings-switch__hint">
          {GHOST_BUDDY_HINT}
        </span>
      </span>
    </SettingsRow>
  );
}

export const RESET_VIDEO_LABEL = 'Reset video position';

/** "Reset video position" (Req 60.7): the Portrait_Bar goes back to the top center. */
export function VideoResetRow({ store = videoPosition }: { store?: VideoPositionStore }) {
  return (
    <SettingsRow>
      <button type="button" className="haunted-button" onClick={() => store.reset()}>
        {RESET_VIDEO_LABEL}
      </button>
    </SettingsRow>
  );
}

/** "Show tutorial again" (Req 58.12): clears the tutorial's done state. */
export function TutorialResetRow({ store = tutorial }: { store?: TutorialStore }) {
  return (
    <SettingsRow>
      <button type="button" className="haunted-button" onClick={() => store.reset()}>
        {SHOW_TUTORIAL_LABEL}
      </button>
    </SettingsRow>
  );
}

/**
 * The settings panel: a list of rows, starting with Lights On Mode. Add a setting by
 * passing more `SettingsRow`s as `children`. Escape closes the panel.
 */
export function SettingsPanel({
  onClose,
  store = clientSettings,
  display,
  children,
}: {
  onClose(): void;
  store?: SettingsStore;
  /** More Display rows, shown after Lights On Mode (Req 58.12). */
  display?: ReactNode;
  /** More `SettingsRow`s or `SettingsGroup`s, shown after the Display group. */
  children?: ReactNode;
}) {
  const firstRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => firstRef.current?.focus(), []);
  useDismiss(rootRef, onClose);
  return (
    <div
      ref={rootRef}
      className="settings-panel"
      role="dialog"
      aria-labelledby="settings-panel-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <HauntedPanel title={SETTINGS_PANEL_TITLE} titleId="settings-panel-title" onClose={onClose}>
        <ul className="settings-panel__list">
          <SettingsGroup title={DISPLAY_GROUP_TITLE}>
            <SettingsRow>
              <LightsOnSwitch store={store} switchRef={firstRef} />
            </SettingsRow>
            {display}
          </SettingsGroup>
          {children}
        </ul>
      </HauntedPanel>
    </div>
  );
}

/**
 * The toolbar's Settings button and the panel it opens (one click to open, one to toggle).
 * Closing returns focus to the button. It never touches media or the room.
 */
export function SettingsControl({
  display,
  children,
}: {
  /** More Display rows for the panel (Req 58.12). */
  display?: ReactNode;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const icon = useImageUrl('icons/settings.png');
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <>
      <button
        type="button"
        className="haunted-button media-controls__toggle"
        data-menu-item="settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Settings"
        title="Settings"
        ref={button}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span
          aria-hidden="true"
          className="device-toggle__icon"
          style={icon === undefined ? undefined : { backgroundImage: icon }}
        />
        <span className="media-controls__state">Settings</span>
      </button>
      {open && (
        <SettingsPanel onClose={close} display={display}>
          {children}
        </SettingsPanel>
      )}
    </>
  );
}
