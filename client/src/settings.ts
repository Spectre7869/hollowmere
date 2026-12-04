import { defaultView, type ViewSetting } from './game/camera';
import { getTouchOnly } from './mode';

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

/**
 * How a touch-only device moves the Avatar (Req 57.5): with the on-screen Joystick, or by
 * tapping Tiles only. Tap-to-move works in both (Req 57.6).
 */
export type MovementSetting = 'joystick' | 'tap';

export const DEFAULT_MOVEMENT_SETTING: MovementSetting = 'joystick';

/** The localStorage key for the Movement choice. */
export const MOVEMENT_STORAGE_KEY = 'hollowmere.movement';

/** The saved Movement choice; anything missing, unknown, or unreadable means the Joystick. */
export function loadMovementSetting(storage: SettingsStorage | null): MovementSetting {
  try {
    const stored = storage?.getItem(MOVEMENT_STORAGE_KEY);
    return stored === 'tap' || stored === 'joystick' ? stored : DEFAULT_MOVEMENT_SETTING;
  } catch {
    return DEFAULT_MOVEMENT_SETTING;
  }
}

/** Saves the Movement choice; returns false when storage fails (the session keeps it). */
export function persistMovementSetting(
  storage: SettingsStorage | null,
  value: MovementSetting,
): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(MOVEMENT_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

/** The Movement choice as an external store, the same shape as `SettingsStore`. */
export class MovementSettingStore {
  private value: MovementSetting;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SettingsStorage | null = null) {
    this.value = loadMovementSetting(storage);
  }

  getSnapshot = (): MovementSetting => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(value: MovementSetting): void {
    if (value === this.value) return;
    this.value = value;
    persistMovementSetting(this.storage, value);
    for (const listener of [...this.listeners]) listener();
  }
}

/** The application-wide Movement choice. */
export const movementSetting = new MovementSettingStore(browserStorage());

/**
 * One saved choice out of a fixed list, as an external store (the View and the Joystick
 * position). Anything missing, unknown, or unreadable in storage means `fallback`; a
 * failed save keeps the choice in memory for the session (Req 27.7).
 */
export class ChoiceSettingStore<T extends string> {
  private value: T;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly key: string,
    private readonly choices: readonly T[],
    fallback: T,
    private readonly storage: SettingsStorage | null = null,
  ) {
    this.value = fallback;
    try {
      const stored = storage?.getItem(key);
      const match = choices.find((c) => c === stored);
      if (match !== undefined) this.value = match;
    } catch {
      // Unreadable storage counts as nothing stored.
    }
  }

  getSnapshot = (): T => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(value: T): void {
    if (value === this.value || !this.choices.includes(value)) return;
    this.value = value;
    try {
      this.storage?.setItem(this.key, value);
    } catch {
      // The session keeps the choice.
    }
    for (const listener of [...this.listeners]) listener();
  }
}

/** Where the Joystick sits above the toolbar (Req 58.1, 58.2). */
export type JoystickPosition = 'left' | 'middle' | 'right';
export const JOYSTICK_POSITION_STORAGE_KEY = 'hollowmere.joystickPosition';
export const JOYSTICK_POSITIONS: readonly JoystickPosition[] = ['left', 'middle', 'right'];
export const DEFAULT_JOYSTICK_POSITION: JoystickPosition = 'right';

/** The Joystick position store; Right when nothing valid is saved. */
export function createJoystickPosition(
  storage: SettingsStorage | null,
): ChoiceSettingStore<JoystickPosition> {
  return new ChoiceSettingStore(
    JOYSTICK_POSITION_STORAGE_KEY,
    JOYSTICK_POSITIONS,
    DEFAULT_JOYSTICK_POSITION,
    storage,
  );
}

/** The application-wide Joystick position. */
export const joystickPosition = createJoystickPosition(browserStorage());

/** The Joystick size (Req 60.5): Small, Medium (the default), or Large. */
export type JoystickSize = 'small' | 'medium' | 'large';
export const JOYSTICK_SIZE_STORAGE_KEY = 'hollowmere.joystickSize';
export const JOYSTICK_SIZES: readonly JoystickSize[] = ['small', 'medium', 'large'];
export const DEFAULT_JOYSTICK_SIZE: JoystickSize = 'medium';
/** The Joystick's width and height for each size, in CSS pixels. */
export const JOYSTICK_SIZE_PX: Readonly<Record<JoystickSize, number>> = {
  small: 96,
  medium: 120,
  large: 144,
};

/** The Joystick size store; Medium when nothing valid is saved. */
export function createJoystickSize(
  storage: SettingsStorage | null,
): ChoiceSettingStore<JoystickSize> {
  return new ChoiceSettingStore(
    JOYSTICK_SIZE_STORAGE_KEY,
    JOYSTICK_SIZES,
    DEFAULT_JOYSTICK_SIZE,
    storage,
  );
}

/** The application-wide Joystick size. */
export const joystickSize = createJoystickSize(browserStorage());

/** The ghost buddy switch (Req 61.6): On by default. */
export type GhostBuddySetting = 'on' | 'off';
export const GHOST_BUDDY_STORAGE_KEY = 'hollowmere.ghostBuddy';

export function createGhostBuddy(
  storage: SettingsStorage | null,
): ChoiceSettingStore<GhostBuddySetting> {
  return new ChoiceSettingStore<GhostBuddySetting>(
    GHOST_BUDDY_STORAGE_KEY,
    ['on', 'off'],
    'on',
    storage,
  );
}

/** The application-wide ghost buddy switch, read by the World_Renderer every frame. */
export const ghostBuddy = createGhostBuddy(browserStorage());

/** The localStorage key for the View choice (Req 58.6). */
export const VIEW_STORAGE_KEY = 'hollowmere.view';
export const VIEW_CHOICES: readonly ViewSetting[] = ['near', 'medium', 'far'];

/** The View store; with nothing saved, the default for this device (Req 60.6). */
export function createViewSetting(
  storage: SettingsStorage | null,
  touchOnly: boolean,
): ChoiceSettingStore<ViewSetting> {
  return new ChoiceSettingStore(VIEW_STORAGE_KEY, VIEW_CHOICES, defaultView(touchOnly), storage);
}

/** The application-wide View choice, read by the World_Renderer every frame. */
export const viewSetting = createViewSetting(browserStorage(), getTouchOnly());

/** The application-wide settings, starting from the stored choice or the OS preference. */
export const clientSettings = (() => {
  const storage = browserStorage();
  return new SettingsStore(
    { lightsOnMode: resolveInitialLightsOn(storage, browserMatchMedia()) },
    storage,
  );
})();
