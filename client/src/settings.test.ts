import { describe, expect, it } from 'vitest';
import {
  clientSettings,
  LIGHTS_ON_STORAGE_KEY,
  persistLightsOn,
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
