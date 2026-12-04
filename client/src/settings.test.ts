import { describe, expect, it } from 'vitest';
import {
  clientSettings,
  DEFAULT_MOVEMENT_SETTING,
  LIGHTS_ON_STORAGE_KEY,
  loadMovementSetting,
  MOVEMENT_STORAGE_KEY,
  MovementSettingStore,
  persistLightsOn,
  persistMovementSetting,
  resolveInitialLightsOn,
  SettingsStore,
} from './settings';

describe('SettingsStore', () => {
  it('starts with Lights_On_Mode off', () => {
    expect(clientSettings.getSnapshot().lightsOnMode).toBe(false);
  });

  it('notifies listeners only when a value changes', () => {
    const store = new SettingsStore();
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.update({ lightsOnMode: false });
    expect(calls).toBe(0);
    const before = store.getSnapshot();
    store.update({ lightsOnMode: true });
    expect(calls).toBe(1);
    expect(store.getSnapshot()).toEqual({ lightsOnMode: true });
    expect(store.getSnapshot()).not.toBe(before);
    off();
    store.update({ lightsOnMode: false });
    expect(calls).toBe(1);
  });
});

describe('Lights_On_Mode persistence', () => {
  const mem = (initial: Record<string, string> = {}) => {
    const data = { ...initial };
    return {
      data,
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => void (data[k] = v),
    };
  };
  const media = (matches: boolean) => () => ({ matches });
  const throwing = {
    getItem: (): string | null => {
      throw new Error('blocked');
    },
    setItem: (): void => {
      throw new Error('quota');
    },
  };

  it('prefers the stored choice over the OS preference', () => {
    expect(resolveInitialLightsOn(mem({ [LIGHTS_ON_STORAGE_KEY]: 'false' }), media(true))).toBe(
      false,
    );
    expect(resolveInitialLightsOn(mem({ [LIGHTS_ON_STORAGE_KEY]: 'true' }), media(false))).toBe(
      true,
    );
  });

  it('uses reduced-motion when nothing is stored, and off without it', () => {
    expect(resolveInitialLightsOn(mem(), media(true))).toBe(true);
    expect(resolveInitialLightsOn(mem(), media(false))).toBe(false);
    expect(resolveInitialLightsOn(null, null)).toBe(false);
  });

  it('treats unreadable storage as nothing stored', () => {
    expect(resolveInitialLightsOn(throwing, media(true))).toBe(true);
  });

  it('saves a change and keeps it in memory when storage fails', () => {
    const storage = mem();
    const store = new SettingsStore({ lightsOnMode: false }, storage);
    store.update({ lightsOnMode: true });
    expect(storage.data[LIGHTS_ON_STORAGE_KEY]).toBe('true');
    const failing = new SettingsStore({ lightsOnMode: false }, throwing);
    expect(() => failing.update({ lightsOnMode: true })).not.toThrow();
    expect(failing.getSnapshot().lightsOnMode).toBe(true);
    expect(persistLightsOn(throwing, true)).toBe(false);
  });
});

describe('Movement setting (Req 57.5)', () => {
  const mem = (initial: Record<string, string> = {}) => {
    const data = { ...initial };
    return {
      data,
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => void (data[k] = v),
    };
  };
  const throwing = {
    getItem: (): string | null => {
      throw new Error('blocked');
    },
    setItem: (): void => {
      throw new Error('quota');
    },
  };

  it('defaults to the Joystick when nothing valid is stored', () => {
    expect(DEFAULT_MOVEMENT_SETTING).toBe('joystick');
    expect(MOVEMENT_STORAGE_KEY).toBe('hollowmere.movement');
    expect(loadMovementSetting(null)).toBe('joystick');
    expect(loadMovementSetting(mem({ [MOVEMENT_STORAGE_KEY]: 'sideways' }))).toBe('joystick');
    expect(loadMovementSetting(throwing)).toBe('joystick');
  });

  it('reads a stored choice', () => {
    expect(loadMovementSetting(mem({ [MOVEMENT_STORAGE_KEY]: 'tap' }))).toBe('tap');
    expect(new MovementSettingStore(mem({ [MOVEMENT_STORAGE_KEY]: 'tap' })).getSnapshot()).toBe(
      'tap',
    );
  });

  it('saves a change, notifies once, and keeps it in memory when storage fails', () => {
    const storage = mem();
    const store = new MovementSettingStore(storage);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set('joystick');
    expect(calls).toBe(0);
    store.set('tap');
    expect(calls).toBe(1);
    expect(storage.data[MOVEMENT_STORAGE_KEY]).toBe('tap');
    const failing = new MovementSettingStore(throwing);
    expect(() => failing.set('tap')).not.toThrow();
    expect(failing.getSnapshot()).toBe('tap');
    expect(persistMovementSetting(throwing, 'tap')).toBe(false);
    expect(persistMovementSetting(null, 'tap')).toBe(false);
  });
});
