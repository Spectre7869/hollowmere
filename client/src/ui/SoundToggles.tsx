import { useSyncExternalStore } from 'react';
import { soundSettings, type SoundSettingsStore } from '../audio/sound-settings';
import { SettingsRow } from './SettingsPanel';

export const AMBIENT_SOUND_LABEL = 'Ambient sound';
export const UI_SOUND_LABEL = 'UI sounds';

function SoundSwitch({ label, on, onToggle }: { label: string; on: boolean; onToggle(): void }) {
  return (
    <button
      type="button"
      role="switch"
      className="haunted-button settings-switch__button"
      aria-checked={on}
      onClick={onToggle}
    >
      {label}: {on ? 'On' : 'Off'}
    </button>
  );
}

/** Two settings rows: the ambient sound switch and the UI sound switch (both off by default). */
export function SoundToggles({ store = soundSettings }: { store?: SoundSettingsStore }) {
  const value = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <>
      <SettingsRow>
        <SoundSwitch
          label={AMBIENT_SOUND_LABEL}
          on={value.ambient}
          onToggle={() => store.update({ ambient: !value.ambient })}
        />
      </SettingsRow>
      <SettingsRow>
        <SoundSwitch
          label={UI_SOUND_LABEL}
          on={value.ui}
          onToggle={() => store.update({ ui: !value.ui })}
        />
      </SettingsRow>
    </>
  );
}
