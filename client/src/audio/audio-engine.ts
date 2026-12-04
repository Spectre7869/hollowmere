/**
 * The Audio_Engine (Req 28): a thin Web Audio layer over the pure plans in `audio-plan.ts`.
 *
 * - Nothing plays, and no `AudioContext` exists, until a sound toggle is on and the User
 *   has made a gesture. Turning a toggle on is itself the gesture; a toggle that was saved
 *   on in an earlier visit waits for the first click or key press (Req 28.1).
 * - Ambient audio (wind, a low drone, and fire crackle) is synthesized here with Web Audio.
 *   UI sounds are the WAV files from the Asset_Generator, fetched through the allowlisted
 *   asset loader (Req 28.2). Nothing else is loaded.
 * - Ambient fades in over 3 s and out over 1 s; every sound plays at 40% or less; in
 *   Lights_On_Mode every sound fades in over at least 500 ms (Req 27.4, 28.3, 28.4, 28.6).
 */
import {
  gainAt,
  planAmbientFadeIn,
  planAmbientFadeOut,
  planUiSound,
  type GainRamp,
} from './audio-plan';
import type { SoundSettingsStore } from './sound-settings';

export type UiSoundId =
  | 'wax-seal'
  | 'panel-open'
  | 'panel-close'
  | 'chat-ping'
  | 'dm-letter'
  | 'room-enter'
  | 'knock'
  | 'ring';

const UI_SOUND_IDS: readonly UiSoundId[] = [
  'wax-seal',
  'panel-open',
  'panel-close',
  'chat-ping',
  'dm-letter',
  'room-enter',
  'knock',
  'ring',
];

export interface AudioEngineDeps {
  settings: SoundSettingsStore;
  /** Current Lights_On_Mode flag, read each time a sound starts. */
  lightsOn(): boolean;
  /** Creates the single `AudioContext`; called only after a toggle is on and a gesture ran. */
  createContext(): AudioContext;
  /** Fetches `sounds/{id}.wav` through the asset loader; null when it cannot be loaded. */
  loadSound(id: UiSoundId): Promise<ArrayBuffer | null>;
}

interface AmbientGraph {
  bus: GainNode;
  sources: AudioScheduledSourceNode[];
}

function noiseBuffer(ctx: AudioContext, seconds: number, fill: (i: number) => number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = fill(i);
  return buffer;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private gestureSeen = false;
  private ambient: AmbientGraph | null = null;
  private ambientRamp: GainRamp | null = null;
  private ambientStopTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly buffers = new Map<UiSoundId, AudioBuffer>();
  private readonly loading = new Set<UiSoundId>();
  private readonly unsubscribe: () => void;

  constructor(private readonly deps: AudioEngineDeps) {
    this.unsubscribe = deps.settings.subscribe(() => {
      // A toggle changing after startup is a User click: the gesture that unlocks audio.
      this.gestureSeen = true;
      this.apply();
    });
  }

  /** Marks that the User acted on the page (click or key); applies toggles saved as on. */
  noteGesture(): void {
    if (this.gestureSeen) return;
    this.gestureSeen = true;
    this.apply();
  }

  /** Plays a UI sound if UI sounds are on; otherwise does nothing (Req 28.1, 28.7). */
  playUi(id: UiSoundId): void {
    const ctx = this.ctx;
    if (!this.deps.settings.getSnapshot().ui || ctx === null) return;
    const buffer = this.buffers.get(id);
    if (!buffer) {
      void this.preload(id);
      return;
    }
    const now = ctx.currentTime;
    const ramp = planUiSound(now, id, { lightsOn: this.deps.lightsOn() });
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(ramp.startValue, ramp.startTime);
    gain.gain.linearRampToValueAtTime(ramp.endValue, ramp.endTime);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain).connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(now);
  }

  dispose(): void {
    this.unsubscribe();
    if (this.ambientStopTimer !== null) clearTimeout(this.ambientStopTimer);
    this.stopAmbientNow();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx !== null) void ctx.close().catch(() => undefined);
  }

  /** Brings audio in line with the toggles. */
  private apply(): void {
    const { ambient, ui } = this.deps.settings.getSnapshot();
    if (!ambient && !ui && this.ctx === null) return;
    if (!this.gestureSeen) return;
    if ((ambient || ui) && this.ctx === null) {
      try {
        this.ctx = this.deps.createContext();
      } catch {
        return;
      }
    }
    const ctx = this.ctx;
    if (ctx === null) return;
    if (ambient || ui) void ctx.resume().catch(() => undefined);
    if (ui) for (const id of UI_SOUND_IDS) void this.preload(id);
    if (ambient) this.startAmbient(ctx);
    else this.fadeOutAmbient(ctx);
  }

  private async preload(id: UiSoundId): Promise<void> {
    const ctx = this.ctx;
    if (ctx === null || this.buffers.has(id) || this.loading.has(id)) return;
    this.loading.add(id);
    try {
      const bytes = await this.deps.loadSound(id);
      if (bytes !== null) this.buffers.set(id, await ctx.decodeAudioData(bytes));
    } catch {
      // A sound that cannot load or decode is simply skipped.
    } finally {
      this.loading.delete(id);
    }
  }

  private startAmbient(ctx: AudioContext): void {
    if (this.ambientStopTimer !== null) {
      clearTimeout(this.ambientStopTimer);
      this.ambientStopTimer = null;
    }
    const now = ctx.currentTime;
    const from = this.ambientRamp ? gainAt(this.ambientRamp, now) : 0;
    if (this.ambient === null) this.ambient = this.buildAmbient(ctx);
    const ramp = planAmbientFadeIn(now, from, { lightsOn: this.deps.lightsOn() });
    this.scheduleRamp(this.ambient.bus, ramp);
  }

  private fadeOutAmbient(ctx: AudioContext): void {
    const graph = this.ambient;
    if (graph === null || this.ambientStopTimer !== null) return;
    const now = ctx.currentTime;
    const ramp = planAmbientFadeOut(now, this.ambientRamp ? gainAt(this.ambientRamp, now) : 0);
    this.scheduleRamp(graph.bus, ramp);
    this.ambientStopTimer = setTimeout(
      () => {
        this.ambientStopTimer = null;
        this.stopAmbientNow();
      },
      (ramp.endTime - ramp.startTime) * 1000 + 50,
    );
  }

  private scheduleRamp(node: GainNode, ramp: GainRamp): void {
    this.ambientRamp = ramp;
    node.gain.cancelScheduledValues(ramp.startTime);
    node.gain.setValueAtTime(ramp.startValue, ramp.startTime);
    node.gain.linearRampToValueAtTime(ramp.endValue, ramp.endTime);
  }

  private stopAmbientNow(): void {
    const graph = this.ambient;
    this.ambient = null;
    this.ambientRamp = null;
    if (graph === null) return;
    for (const s of graph.sources) {
      try {
        s.stop();
      } catch {
        // Already stopped.
      }
      s.disconnect();
    }
    graph.bus.disconnect();
  }

  /** Wind (band-passed noise with a slow sweep), a low drone, and sparse fire crackle. */
  private buildAmbient(ctx: AudioContext): AmbientGraph {
    const sources: AudioScheduledSourceNode[] = [];
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(ctx.destination);

    // Wind.
    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuffer(ctx, 4, () => Math.random() * 2 - 1);
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.5;
    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.08;
    const sweepDepth = ctx.createGain();
    sweepDepth.gain.value = 180;
    sweep.connect(sweepDepth).connect(windFilter.frequency);
    wind.connect(windFilter).connect(windGain).connect(bus);
    sources.push(wind, sweep);

    // Drone: two low, slightly detuned tones.
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.18;
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 220;
    for (const freq of [55, 82.6]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(droneFilter);
      sources.push(osc);
    }
    droneFilter.connect(droneGain).connect(bus);

    // Crackle: a looped buffer of rare, short noise pops.
    const crackle = ctx.createBufferSource();
    let pop = 0;
    crackle.buffer = noiseBuffer(ctx, 5, () => {
      if (pop <= 0 && Math.random() < 0.00008) pop = 220;
      if (pop <= 0) return 0;
      pop--;
      return (Math.random() * 2 - 1) * (pop / 220);
    });
    crackle.loop = true;
    const crackleFilter = ctx.createBiquadFilter();
    crackleFilter.type = 'highpass';
    crackleFilter.frequency.value = 1500;
    const crackleGain = ctx.createGain();
    crackleGain.gain.value = 0.3;
    crackle.connect(crackleFilter).connect(crackleGain).connect(bus);
    sources.push(crackle);

    for (const s of sources) s.start();
    return { bus, sources };
  }
}
