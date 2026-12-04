import { describe, expect, it } from 'vitest';
import {
  ChoiceSettingStore,
  clientSettings,
  createGhostBuddy,
  GHOST_BUDDY_STORAGE_KEY,
  createJoystickPosition,
  createJoystickSize,
  JOYSTICK_SIZE_PX,
  JOYSTICK_SIZE_STORAGE_KEY,
  DEFAULT_JOYSTICK_POSITION,
  JOYSTICK_POSITION_STORAGE_KEY,
  createViewSetting,
  VIEW_STORAGE_KEY,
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

describe('choice settings and View (Req 58.6)', () => {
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

  it('reads a saved choice and ignores unknown or unreadable values', () => {
    const choices = ['a', 'b'] as const;
    expect(new ChoiceSettingStore('k', choices, 'a', mem({ k: 'b' })).getSnapshot()).toBe('b');
    expect(new ChoiceSettingStore('k', choices, 'a', mem({ k: 'z' })).getSnapshot()).toBe('a');
    expect(new ChoiceSettingStore('k', choices, 'a', throwing).getSnapshot()).toBe('a');
  });

  it('saves a change, notifies once, refuses unknown values, and survives a failed save', () => {
    const storage = mem();
    const store = new ChoiceSettingStore<'a' | 'b'>('k', ['a', 'b'], 'a', storage);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set('a');
    store.set('c' as 'a');
    expect(calls).toBe(0);
    store.set('b');
    expect(calls).toBe(1);
    expect(storage.data['k']).toBe('b');
    const failing = new ChoiceSettingStore<'a' | 'b'>('k', ['a', 'b'], 'a', throwing);
    failing.set('b');
    expect(failing.getSnapshot()).toBe('b');
  });

  it('defaults the View to Medium on touch-only devices, and a saved View wins (Req 60.6)', () => {
    expect(VIEW_STORAGE_KEY).toBe('hollowmere.view');
    expect(createViewSetting(mem(), true).getSnapshot()).toBe('medium');
    expect(createViewSetting(mem(), false).getSnapshot()).toBe('near');
    expect(createViewSetting(mem({ [VIEW_STORAGE_KEY]: 'far' }), true).getSnapshot()).toBe('far');
    expect(createViewSetting(mem({ [VIEW_STORAGE_KEY]: 'medium' }), false).getSnapshot()).toBe(
      'medium',
    );
  });
});

describe('Joystick position (Req 58.1)', () => {
  it('defaults to Right and reads a saved position', () => {
    expect(DEFAULT_JOYSTICK_POSITION).toBe('right');
    expect(JOYSTICK_POSITION_STORAGE_KEY).toBe('hollowmere.joystickPosition');
    expect(createJoystickPosition(null).getSnapshot()).toBe('right');
    const saved = { getItem: () => 'middle', setItem: () => {} };
    expect(createJoystickPosition(saved).getSnapshot()).toBe('middle');
    const bad = { getItem: () => 'top', setItem: () => {} };
    expect(createJoystickPosition(bad).getSnapshot()).toBe('right');
  });

  it('saves a new position', () => {
    const data: Record<string, string> = {};
    const store = createJoystickPosition({
      getItem: (k) => data[k] ?? null,
      setItem: (k, v) => void (data[k] = v),
    });
    store.set('left');
    expect(data[JOYSTICK_POSITION_STORAGE_KEY]).toBe('left');
  });
});

describe('Joystick size (Req 60.5)', () => {
  it('defaults to Medium and maps the sizes to 96, 120, and 144 px', () => {
    expect(JOYSTICK_SIZE_STORAGE_KEY).toBe('hollowmere.joystickSize');
    expect(createJoystickSize(null).getSnapshot()).toBe('medium');
    expect(createJoystickSize({ getItem: () => 'small', setItem: () => {} }).getSnapshot()).toBe(
      'small',
    );
    expect(JOYSTICK_SIZE_PX).toEqual({ small: 96, medium: 120, large: 144 });
  });
});

describe('Ghost buddy switch (Req 61.6)', () => {
  it('is On by default and saves Off', () => {
    expect(GHOST_BUDDY_STORAGE_KEY).toBe('hollowmere.ghostBuddy');
    const data: Record<string, string> = {};
    const store = createGhostBuddy({
      getItem: (k) => data[k] ?? null,
      setItem: (k, v) => void (data[k] = v),
    });
    expect(store.getSnapshot()).toBe('on');
    store.set('off');
    expect(data[GHOST_BUDDY_STORAGE_KEY]).toBe('off');
    expect(createGhostBuddy({ getItem: () => 'off', setItem: () => {} }).getSnapshot()).toBe('off');
  });
});
