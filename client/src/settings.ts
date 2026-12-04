/**
 * Client display settings, as a tiny external store that React (`useSyncExternalStore`)
 * and the World_Renderer (which reads it every frame) both use. It holds the
 * Lights_On_Mode flag (Req 27): the choice is saved in localStorage, the OS
 * reduced-motion preference is the default when nothing is stored, and the choice stays in
 * memory for the session when storage fails.
 */
export interface ClientSettings {
  /** Lights_On_Mode: calmer effects, for example a static Active_Speaker flame (Req 17.9). */
  lightsOnMode: boolean;
}

export const DEFAULT_SETTINGS: ClientSettings = { lightsOnMode: false };

/** The localStorage key for the Lights_On_Mode choice. */
export const LIGHTS_ON_STORAGE_KEY = 'hollowmere.lightsOn';

/** The slice of `Storage` the settings use, so tests can inject one. */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The slice of `window.matchMedia` the settings use. */
export type MatchMediaFn = (query: string) => { matches: boolean };

/**
 * The initial Lights_On_Mode value: the stored choice, else the OS reduced-motion
 * preference, else off. Unreadable storage counts as nothing stored (Req 27.7, 27.10).
 */
export function resolveInitialLightsOn(
  storage: SettingsStorage | null,
  matchMedia: MatchMediaFn | null,
): boolean {
  try {
    const stored = storage?.getItem(LIGHTS_ON_STORAGE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch {
    // Storage is blocked; fall through to the OS preference.
  }
  try {
    return matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

/** Saves the choice; returns false when storage fails (the session keeps the choice). */
export function persistLightsOn(storage: SettingsStorage | null, value: boolean): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(LIGHTS_ON_STORAGE_KEY, String(value));
    return true;
  } catch {
    return false;
  }
}

/** Browser storage, or null when it is missing or access throws. */
function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function browserMatchMedia(): MatchMediaFn | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? (q) => window.matchMedia(q)
    : null;
}

/** Marks `<html data-lights-on>` so CSS can reduce animation and flicker (Req 27.1). */
export function applyLightsOnAttribute(root: HTMLElement, lightsOn: boolean): void {
  root.dataset['lightsOn'] = String(lightsOn);
}

export class SettingsStore {
  private value: ClientSettings;
  private readonly listeners = new Set<() => void>();

  constructor(
    initial: ClientSettings = DEFAULT_SETTINGS,
    private readonly storage: SettingsStorage | null = null,
  ) {
    this.value = { ...initial };
  }

  getSnapshot = (): ClientSettings => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  update(patch: Partial<ClientSettings>): void {
    const next = { ...this.value, ...patch };
    if (next.lightsOnMode === this.value.lightsOnMode) return;
    this.value = next;
    persistLightsOn(this.storage, next.lightsOnMode);
    for (const listener of [...this.listeners]) listener();
  }
}

/** The application-wide settings, starting from the stored choice or the OS preference. */
export const clientSettings = (() => {
  const storage = browserStorage();
  return new SettingsStore(
    { lightsOnMode: resolveInitialLightsOn(storage, browserMatchMedia()) },
    storage,
  );
})();
