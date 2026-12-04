import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { clientSettings, type SettingsStore } from '../settings';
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
