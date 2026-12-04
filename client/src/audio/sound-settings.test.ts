import { describe, expect, it } from 'vitest';
import { AudioEngine } from './audio-engine';
import { loadSoundSettings, SOUND_STORAGE_KEY, SoundSettingsStore } from './sound-settings';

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

describe('sound toggles (Req 28.1, 28.5)', () => {
  it('start off, with no storage, empty storage, or garbage', () => {
    const off = { ambient: false, ui: false };
    expect(new SoundSettingsStore(null).getSnapshot()).toEqual(off);
    expect(loadSoundSettings(mem())).toEqual(off);
    expect(loadSoundSettings(mem({ [SOUND_STORAGE_KEY]: '{nope' }))).toEqual(off);
    expect(loadSoundSettings(mem({ [SOUND_STORAGE_KEY]: '"on"' }))).toEqual(off);
    expect(loadSoundSettings(throwing)).toEqual(off);
  });

  it('saves each toggle separately and reads them back', () => {
    const storage = mem();
    const store = new SoundSettingsStore(storage);
    store.update({ ambient: true });
    expect(new SoundSettingsStore(storage).getSnapshot()).toEqual({ ambient: true, ui: false });
    store.update({ ui: true });
    expect(new SoundSettingsStore(storage).getSnapshot()).toEqual({ ambient: true, ui: true });
  });

  it('keeps the choice in memory when storage fails, and notifies only on change', () => {
    const store = new SoundSettingsStore(throwing);
    let calls = 0;
    store.subscribe(() => calls++);
    store.update({ ui: false });
    expect(calls).toBe(0);
    expect(() => store.update({ ui: true })).not.toThrow();
    expect(store.getSnapshot().ui).toBe(true);
    expect(calls).toBe(1);
  });
});

describe('AudioEngine start-up (Req 28.1)', () => {
  it('creates no AudioContext until a toggle is on and the User has acted', () => {
    let created = 0;
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      resume: () => Promise.resolve(),
      close: () => Promise.resolve(),
    } as unknown as AudioContext;
    const makeEngine = (settings: SoundSettingsStore) =>
      new AudioEngine({
        settings,
        lightsOn: () => false,
        createContext: () => {
          created++;
          return fakeCtx;
        },
        loadSound: () => Promise.resolve(null),
      });

    // Toggles off: a gesture alone creates nothing, and UI sounds are silent.
    const off = new SoundSettingsStore(null);
    const engine = makeEngine(off);
    engine.noteGesture();
    engine.playUi('chat-ping');
    expect(created).toBe(0);

    // Saved as on: still nothing until the first gesture.
    const saved = new SoundSettingsStore(
      mem({ [SOUND_STORAGE_KEY]: '{"ambient":false,"ui":true}' }),
    );
    const restored = makeEngine(saved);
    expect(created).toBe(0);
    restored.noteGesture();
    expect(created).toBe(1);

    // Turning a toggle on is itself the gesture.
    off.update({ ui: true });
    expect(created).toBe(2);
    engine.dispose();
    restored.dispose();
  });
});
