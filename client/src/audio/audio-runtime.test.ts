import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { AudioEngine, type UiSoundId } from './audio-engine';
import { LIGHTS_ON_MIN_FADE_IN_S, QUICK_ACTION_SOUNDS } from './audio-plan';
import { wireUiSounds } from './audio-runtime';
import { SoundSettingsStore } from './sound-settings';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A stand-in AudioContext that records each started sound and its gain ramp end. */
function fakeContext() {
  const started: Array<{ id: string; rampEnd: number }> = [];
  const ctx = {
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
    decodeAudioData: (bytes: ArrayBuffer) =>
      Promise.resolve({ id: new TextDecoder().decode(bytes) }),
    createGain() {
      const gain = {
        rampEnd: 0,
        gain: {
          setValueAtTime: () => undefined,
          linearRampToValueAtTime: (_v: number, t: number) => void (gain.rampEnd = t),
        },
        connect: (next: unknown) => next,
        disconnect: () => undefined,
      };
      return gain;
    },
    createBufferSource() {
      let out: { rampEnd: number } | null = null;
      const source = {
        buffer: null as { id: string } | null,
        onended: null as unknown,
        connect: (gain: { rampEnd: number }) => {
          out = gain;
          return gain;
        },
        disconnect: () => undefined,
        start: () => started.push({ id: source.buffer!.id, rampEnd: out!.rampEnd }),
      };
      return source;
    },
  };
  return { ctx: ctx as unknown as AudioContext, started };
}

async function setup(lightsOn = false) {
  const settings = new SoundSettingsStore(null);
  const { ctx, started } = fakeContext();
  const engine = new AudioEngine({
    settings,
    lightsOn: () => lightsOn,
    createContext: () => ctx,
    loadSound: (id: UiSoundId) => Promise.resolve(new TextEncoder().encode(id).buffer),
  });
  const bus = createEventBus<ClientEvents>();
  wireUiSounds(bus, (id) => engine.playUi(id));
  const emitAll = () => {
    bus.emit('wave:received', { fromId: 'ada', fromName: 'Ada' });
    bus.emit('knock:heard', { userId: 'bo', name: 'Bo', areaId: 'The Library', at: 0 });
    bus.emit('ring:received', { fromId: 'ada', fromName: 'Ada', areaName: '' });
  };
  return { settings, engine, started, emitAll };
}

describe('Trick or Treat sounds (Req 59.8, 59.9)', () => {
  it('plays wax-seal for a treat and knock for a trick, only while UI sounds are on', async () => {
    const { settings, engine, started } = await setup();
    const bus = createEventBus<ClientEvents>();
    wireUiSounds(bus, (id) => engine.playUi(id));
    engine.noteGesture();
    bus.emit('trickortreat:received', { fromName: 'Bo', choice: 'treat' });
    expect(started).toEqual([]);
    settings.update({ ui: true });
    await flush();
    bus.emit('trickortreat:received', { fromName: 'Bo', choice: 'treat' });
    bus.emit('trickortreat:received', { fromName: 'Bo', choice: 'trick' });
    expect(started.map((s) => s.id)).toEqual(['wax-seal', 'knock']);
    engine.dispose();
  });
});

describe('quick-interaction sounds (Req 44.8, 45.3, 45.8, 46.11, 28.7)', () => {
  it('maps Wave, Knock, and Ring letters to chat-ping, knock, and ring', () => {
    expect(QUICK_ACTION_SOUNDS).toEqual({
      'wave:received': 'chat-ping',
      'knock:heard': 'knock',
      'ring:received': 'ring',
    });
  });

  it('plays the sounds only while UI sounds are on', async () => {
    const { settings, engine, started, emitAll } = await setup();
    engine.noteGesture();
    emitAll();
    expect(started).toEqual([]);

    settings.update({ ui: true });
    await flush();
    emitAll();
    expect(started.map((s) => s.id)).toEqual(['chat-ping', 'knock', 'ring']);

    settings.update({ ui: false });
    emitAll();
    expect(started).toHaveLength(3);
    engine.dispose();
  });

  it('fades the knock and ring sounds in over at least 500 ms in Lights_On_Mode', async () => {
    const { settings, engine, started, emitAll } = await setup(true);
    settings.update({ ui: true });
    await flush();
    emitAll();
    expect(started).toHaveLength(3);
    for (const s of started) expect(s.rampEnd).toBeGreaterThanOrEqual(LIGHTS_ON_MIN_FADE_IN_S);
    engine.dispose();
  });
});
