/**
 * The ambient and UI sound toggles (Req 28.1, 28.5, 28.7): both off by default, saved in
 * localStorage, and kept in memory for the session when storage fails. Same external-store
 * shape as `SettingsStore`, so React (`useSyncExternalStore`) and the engine share it.
 */
import type { SettingsStorage } from '../settings';

export interface SoundSettings {
  ambient: boolean;
  ui: boolean;
}

export const DEFAULT_SOUND_SETTINGS: SoundSettings = { ambient: false, ui: false };

/** The localStorage key for both toggles, stored as JSON. */
export const SOUND_STORAGE_KEY = 'hollowmere.sound';

/** Reads the saved toggles; anything missing, malformed, or unreadable means off. */
export function loadSoundSettings(storage: SettingsStorage | null): SoundSettings {
  try {
    const raw = storage?.getItem(SOUND_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SOUND_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_SOUND_SETTINGS };
    const p = parsed as Record<string, unknown>;
    return { ambient: p['ambient'] === true, ui: p['ui'] === true };
  } catch {
    return { ...DEFAULT_SOUND_SETTINGS };
  }
}

/** Saves the toggles; returns false when storage fails. */
export function persistSoundSettings(
  storage: SettingsStorage | null,
  value: SoundSettings,
): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(SOUND_STORAGE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export class SoundSettingsStore {
  private value: SoundSettings;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SettingsStorage | null = null) {
    this.value = loadSoundSettings(storage);
  }

  getSnapshot = (): SoundSettings => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  update(patch: Partial<SoundSettings>): void {
    const next = { ...this.value, ...patch };
    if (next.ambient === this.value.ambient && next.ui === this.value.ui) return;
    this.value = next;
    persistSoundSettings(this.storage, next);
    for (const listener of [...this.listeners]) listener();
  }
}

function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The application-wide sound toggles. */
export const soundSettings = new SoundSettingsStore(browserStorage());
