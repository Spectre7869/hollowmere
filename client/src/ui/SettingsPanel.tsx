import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getTouchOnly } from '../mode';
import type { ViewSetting } from '../game/camera';
import {
  clientSettings,
  viewSetting,
  type ChoiceSettingStore,
  movementSetting,
  type MovementSetting,
  type MovementSettingStore,
  type SettingsStore,
} from '../settings';
import { HauntedPanel } from './HauntedPanel';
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

/** One labeled row in the settings panel. Other settings (sound toggles) add rows. */
export function SettingsRow({ children }: { children: ReactNode }) {
  return <li className="settings-panel__row">{children}</li>;
}

/** One option of a settings choice. */
export interface SettingsOption<T extends string> {
  value: T;
  label: string;
}

/**
 * A labeled choice of options as a radio group of haunted buttons, the checked one lit
 * like an "On" switch. Used for View (Req 58.6) and the Joystick position (Req 58.1).
 */
export function SettingsChoice<T extends string>({
  label,
  options,
  store,
}: {
  label: string;
  options: readonly SettingsOption<T>[];
  store: ChoiceSettingStore<T>;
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
  { value: 'far', label: 'Far' },
];

/** "View: Near / Far" (Req 58.6): Far shows more of the World at 1x. Applies at once. */
export function ViewSettingRow({
  store = viewSetting,
}: {
  store?: ChoiceSettingStore<ViewSetting>;
}) {
  return <SettingsChoice label={VIEW_LABEL} options={VIEW_OPTIONS} store={store} />;
}

export const MOVEMENT_LABEL = 'Movement';
export const MOVEMENT_HINT = 'Tap to move always works.';
const MOVEMENT_OPTIONS: readonly { value: MovementSetting; label: string }[] = [
  { value: 'joystick', label: 'Joystick' },
  { value: 'tap', label: 'Tap to move' },
];

/**
 * The "Movement: Joystick / Tap to move" row (Req 57.5), shown only on touch-only devices,
 * where the Joystick can appear. The choice applies at once and is saved in localStorage.
 */
export function MovementSettingRow({
  store = movementSetting,
  touchOnly = getTouchOnly(),
}: {
  store?: MovementSettingStore;
  touchOnly?: boolean;
}) {
  const value = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const labelId = useId();
  const hintId = useId();
  if (!touchOnly) return null;
  return (
    <SettingsRow>
      <span className="settings-switch">
        <span id={labelId} className="settings-choice__label">
          {MOVEMENT_LABEL}
        </span>
        <span
          className="settings-choice"
          role="radiogroup"
          aria-labelledby={labelId}
          aria-describedby={hintId}
        >
          {MOVEMENT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              className="haunted-button settings-switch__button"
              data-movement={option.value}
              aria-checked={value === option.value}
              onClick={() => store.set(option.value)}
            >
              {option.label}
            </button>
          ))}
        </span>
        <span id={hintId} className="settings-switch__hint">
          {MOVEMENT_HINT}
        </span>
      </span>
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
  children,
}: {
  onClose(): void;
  store?: SettingsStore;
  /** More `SettingsRow`s, shown after Lights On Mode. */
  children?: ReactNode;
}) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => firstRef.current?.focus(), []);
  return (
    <div
      className="settings-panel"
      role="dialog"
      aria-labelledby="settings-panel-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <HauntedPanel title={SETTINGS_PANEL_TITLE} titleId="settings-panel-title">
        <ul className="settings-panel__list">
          <SettingsRow>
            <LightsOnSwitch store={store} switchRef={firstRef} />
          </SettingsRow>
          {children}
        </ul>
        <button type="button" className="haunted-button" onClick={onClose}>
          Close
        </button>
      </HauntedPanel>
    </div>
  );
}

/**
 * The toolbar's Settings button and the panel it opens (one click to open, one to toggle).
 * Closing returns focus to the button. It never touches media or the room.
 */
export function SettingsControl({ children }: { children?: ReactNode }) {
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
      {open && <SettingsPanel onClose={close}>{children}</SettingsPanel>}
    </>
  );
}
