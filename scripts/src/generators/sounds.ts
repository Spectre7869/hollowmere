/**
 * Sound generator (Req 28.2, 29.1): the short pre-generated UI sounds, written as
 * mono 16-bit WAV files under `sounds/`. The ambient bed (wind, low drone,
 * crackle) is synthesized at runtime by the client's Web Audio engine instead.
 *
 * Every sound lasts `SOUND_SECONDS` and is normalized to `SOUND_PEAK`, so the
 * client can apply its 40% volume on top and stay under the per-sound cap, and
 * so the 500 ms fade-in the Audio_Engine adds in Lights_On_Mode (Req 27.4) still
 * leaves the sound audible. Noise comes from this script's own seeded stream
 * (`createRng('sounds')`), so no other asset changes when this script changes.
 */
import type { AssetGenerator } from '../generator';
import type { Rng } from '../rng';

export const SOUND_SAMPLE_RATE = 22050;
export const SOUND_SECONDS = 1;
/** Peak sample magnitude of every generated sound (full scale is 1). */
export const SOUND_PEAK = 0.8;

/** UI sound ids; the client plays `sounds/{id}.wav`. */
export const UI_SOUND_IDS = [
  'wax-seal',
  'panel-open',
  'panel-close',
  'chat-ping',
  'dm-letter',
  'room-enter',
] as const;
export type UiSoundId = (typeof UI_SOUND_IDS)[number];

export const soundPath = (id: string): string => `sounds/${id}.wav`;

/** Every sound file the Asset_Generator must write. */
export const SOUND_ASSETS: readonly string[] = UI_SOUND_IDS.map(soundPath);

const N = SOUND_SAMPLE_RATE * SOUND_SECONDS;
const TAU = Math.PI * 2;

/** Adds a decaying sine partial starting at `start` seconds. */
function addTone(
  buf: Float64Array,
  freq: number,
  start: number,
  decay: number,
  amp: number,
  sweepTo = freq,
): void {
  const from = Math.floor(start * SOUND_SAMPLE_RATE);
  let phase = 0;
  for (let i = from; i < buf.length; i++) {
    const t = (i - from) / SOUND_SAMPLE_RATE;
    const f = freq + (sweepTo - freq) * Math.min(1, t / 0.15);
    phase += (TAU * f) / SOUND_SAMPLE_RATE;
    buf[i] = (buf[i] ?? 0) + Math.sin(phase) * Math.exp(-t / decay) * amp;
  }
}

/** Adds a bell: a fundamental plus a quiet inharmonic partial. */
function addBell(buf: Float64Array, freq: number, start: number, decay: number, amp: number): void {
  addTone(buf, freq, start, decay, amp);
  addTone(buf, freq * 2.76, start, decay * 0.5, amp * 0.25);
}

/** Adds low-passed noise with an exponential decay (paper, wood, air). */
function addNoise(
  buf: Float64Array,
  rng: Rng,
  start: number,
  decay: number,
  amp: number,
  smooth: number,
): void {
  const from = Math.floor(start * SOUND_SAMPLE_RATE);
  let lp = 0;
  for (let i = from; i < buf.length; i++) {
    const t = (i - from) / SOUND_SAMPLE_RATE;
    lp += (rng.next() * 2 - 1 - lp) * smooth;
    buf[i] = (buf[i] ?? 0) + lp * Math.exp(-t / decay) * amp;
  }
}

/** Soft 8 ms attack and 60 ms release, then normalize to `SOUND_PEAK`. */
function finish(buf: Float64Array, targetPeak = SOUND_PEAK): Float64Array {
  const attack = Math.floor(0.008 * SOUND_SAMPLE_RATE);
  const release = Math.floor(0.06 * SOUND_SAMPLE_RATE);
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    let g = 1;
    if (i < attack) g = i / attack;
    if (i >= buf.length - release) g = Math.min(g, (buf.length - 1 - i) / release);
    buf[i] = (buf[i] ?? 0) * g;
    peak = Math.max(peak, Math.abs(buf[i] ?? 0));
  }
  const scale = peak > 0 ? targetPeak / peak : 0;
  for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] ?? 0) * scale;
  return buf;
}

/** Builds one UI sound's samples. Exported for tests. */
export function synthUiSound(id: UiSoundId, rng: Rng): Float64Array {
  const buf = new Float64Array(N);
  switch (id) {
    case 'wax-seal': // a soft wooden press
      addTone(buf, 190, 0, 0.12, 1, 80);
      addNoise(buf, rng, 0, 0.03, 0.5, 0.25);
      addBell(buf, 523.25, 0.04, 0.25, 0.15);
      break;
    case 'panel-open': // rising pair
      addBell(buf, 659.25, 0, 0.22, 0.8);
      addBell(buf, 880, 0.12, 0.3, 1);
      break;
    case 'panel-close': // falling pair
      addBell(buf, 880, 0, 0.2, 0.8);
      addBell(buf, 587.33, 0.12, 0.3, 1);
      break;
    case 'chat-ping': // one small bell
      addBell(buf, 987.77, 0, 0.3, 1);
      break;
    case 'dm-letter': // paper rustle, then a warm two-note bell
      addNoise(buf, rng, 0, 0.08, 0.5, 0.35);
      addBell(buf, 1046.5, 0.14, 0.3, 0.8);
      addBell(buf, 1567.98, 0.28, 0.35, 0.8);
      break;
    case 'room-enter': // a low, gentle swell
      addNoise(buf, rng, 0, 0.25, 0.4, 0.05);
      addTone(buf, 110, 0, 0.35, 1);
      addTone(buf, 164.81, 0.08, 0.3, 0.5);
      break;
  }
  return finish(buf);
}

/**
 * Phase-1 sounds (Req 55.5): the knock (three short wooden knocks) and the ring
 * (two soft bell tones). They peak at 40% of full scale (the generated files
 * carry the cap themselves, below the 0.8 of the UI sounds above), are shorter
 * than one second, and are synthesized without the RNG so the stream the older
 * sounds consume is untouched. The Audio_Engine's Lights_On_Mode fade-in
 * (500 ms or longer) applies to them like every other sound.
 */
export const PHASE1_SOUND_IDS = ['knock', 'ring'] as const;
export type Phase1SoundId = (typeof PHASE1_SOUND_IDS)[number];

/** Peak sample magnitude of the Phase-1 sounds; a little under 0.4 so 16-bit rounding stays below the cap. */
export const PHASE1_SOUND_PEAK = 0.39;
export const PHASE1_SOUND_SECONDS: Readonly<Record<Phase1SoundId, number>> = {
  knock: 0.6,
  ring: 0.9,
};

/** Every Phase-1 sound file the Asset_Generator must write. */
export const PHASE1_SOUND_ASSETS: readonly string[] = PHASE1_SOUND_IDS.map(soundPath);

/** A hollow wooden tap: a fast pitch drop plus a short, higher knock overtone. */
function addKnock(buf: Float64Array, start: number, amp: number): void {
  addTone(buf, 240, start, 0.035, amp, 150);
  addTone(buf, 520, start, 0.012, amp * 0.5, 380);
}

/** Builds a Phase-1 sound's samples. Exported for tests. */
export function synthPhase1Sound(id: Phase1SoundId): Float64Array {
  const buf = new Float64Array(Math.round(PHASE1_SOUND_SECONDS[id] * SOUND_SAMPLE_RATE));
  if (id === 'knock') {
    addKnock(buf, 0.02, 1);
    addKnock(buf, 0.2, 0.9);
    addKnock(buf, 0.38, 1);
  } else {
    addBell(buf, 783.99, 0.02, 0.16, 0.8);
    addBell(buf, 1046.5, 0.3, 0.2, 1);
  }
  return finish(buf, PHASE1_SOUND_PEAK);
}

export const soundsGenerator: AssetGenerator = {
  name: 'sounds',
  run(ctx) {
    for (const id of UI_SOUND_IDS) {
      ctx.writeWav(soundPath(id), synthUiSound(id, ctx.rng), { sampleRate: SOUND_SAMPLE_RATE });
    }
    for (const id of PHASE1_SOUND_IDS) {
      ctx.writeWav(soundPath(id), synthPhase1Sound(id), { sampleRate: SOUND_SAMPLE_RATE });
    }
  },
};
