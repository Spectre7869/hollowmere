import { describe, expect, it } from 'vitest';
import { REQUIRED_SOUNDS } from '../asset-inventory';
import { captureGenerator } from '../capture';
import { encodeWav, WAV_HEADER_BYTES } from '../wav';
import {
  PHASE1_SOUND_ASSETS,
  PHASE1_SOUND_IDS,
  synthPhase1Sound,
  SOUND_PEAK,
  SOUND_SAMPLE_RATE,
  SOUND_SECONDS,
  soundsGenerator,
  UI_SOUND_IDS,
} from './sounds';

describe('sounds generator (Req 28.2, 29.1)', () => {
  it('writes every required sound, one second long, peaking under the cap', async () => {
    const out = await captureGenerator(soundsGenerator);
    const ui = [...out.wavs].filter(([path]) => !PHASE1_SOUND_ASSETS.includes(path));
    expect(ui.map(([path]) => path).sort()).toEqual([...REQUIRED_SOUNDS].sort());
    expect(REQUIRED_SOUNDS).toHaveLength(UI_SOUND_IDS.length);
    for (const [, samples] of ui) {
      expect(samples.length).toBe(SOUND_SAMPLE_RATE * SOUND_SECONDS);
      let peak = 0;
      for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i] ?? 0));
      expect(peak).toBeLessThanOrEqual(SOUND_PEAK + 1e-9);
      expect(peak).toBeGreaterThan(0.5);
    }
  });

  it('is deterministic: two runs give byte-identical WAV files', async () => {
    const a = await captureGenerator(soundsGenerator);
    const b = await captureGenerator(soundsGenerator);
    for (const [path, samples] of a.wavs) {
      const x = encodeWav(samples, { sampleRate: SOUND_SAMPLE_RATE });
      const y = encodeWav(b.wavs.get(path) ?? [], { sampleRate: SOUND_SAMPLE_RATE });
      expect(x.ok && y.ok && x.value.equals(y.value)).toBe(true);
    }
  });

  it('encodes valid 16-bit mono PCM WAV headers', async () => {
    const out = await captureGenerator(soundsGenerator);
    for (const samples of out.wavs.values()) {
      const wav = encodeWav(samples, { sampleRate: SOUND_SAMPLE_RATE });
      if (!wav.ok) throw new Error('encode failed');
      const buf = wav.value;
      expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
      expect(buf.toString('ascii', 8, 12)).toBe('WAVE');
      expect(buf.readUInt16LE(22)).toBe(1);
      expect(buf.readUInt32LE(24)).toBe(SOUND_SAMPLE_RATE);
      expect(buf.readUInt16LE(34)).toBe(16);
      expect(buf.length).toBe(WAV_HEADER_BYTES + samples.length * 2);
      expect(buf.readUInt32LE(40)).toBe(samples.length * 2);
    }
  });

  it('starts and ends at silence so sounds never click', async () => {
    const out = await captureGenerator(soundsGenerator);
    for (const samples of out.wavs.values()) {
      expect(Math.abs(samples[0] ?? 1)).toBeLessThan(0.01);
      expect(Math.abs(samples[samples.length - 1] ?? 1)).toBeLessThan(0.01);
    }
  });
});

describe('knock and ring sounds (Req 55.5)', () => {
  it('writes sounds/knock.wav and sounds/ring.wav', async () => {
    const out = await captureGenerator(soundsGenerator);
    expect([...PHASE1_SOUND_ASSETS].sort()).toEqual(['sounds/knock.wav', 'sounds/ring.wav']);
    for (const path of PHASE1_SOUND_ASSETS) expect(out.wavs.has(path)).toBe(true);
  });

  it('is shorter than 1 s, peaks at no more than 0.4, and starts and ends silent', async () => {
    const out = await captureGenerator(soundsGenerator);
    for (const path of PHASE1_SOUND_ASSETS) {
      const samples = out.wavs.get(path) as ArrayLike<number>;
      expect(samples.length / SOUND_SAMPLE_RATE).toBeLessThan(1);
      let peak = 0;
      for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i] ?? 0));
      expect(peak).toBeLessThanOrEqual(0.4);
      expect(peak).toBeGreaterThan(0.3);
      expect(Math.abs(samples[0] ?? 1)).toBeLessThan(0.01);
      expect(Math.abs(samples[samples.length - 1] ?? 1)).toBeLessThan(0.01);
      const wav = encodeWav(samples, { sampleRate: SOUND_SAMPLE_RATE });
      if (!wav.ok) throw new Error('encode failed');
      expect(wav.value.toString('ascii', 0, 4)).toBe('RIFF');
      expect(wav.value.toString('ascii', 8, 12)).toBe('WAVE');
      expect(wav.value.readUInt16LE(34)).toBe(16);
    }
  });

  it('knock has three separate knocks and ring has two bell tones', () => {
    const rate = SOUND_SAMPLE_RATE;
    const bursts = (id: 'knock' | 'ring', window: number, thresh: number): number => {
      const s = synthPhase1Sound(id);
      let count = 0;
      let quiet = true;
      for (let i = 0; i + window < s.length; i += window) {
        let m = 0;
        for (let j = i; j < i + window; j++) m = Math.max(m, Math.abs(s[j] ?? 0));
        if (m > thresh && quiet) count++;
        quiet = m < thresh * 0.4;
      }
      return count;
    };
    expect(bursts('knock', Math.round(rate * 0.01), 0.15)).toBe(3);
    // The second bell strikes at 0.3 s on top of the fading first one.
    const ring = synthPhase1Sound('ring');
    const maxIn = (a: number, b: number): number => {
      let m = 0;
      for (let i = Math.round(a * rate); i < Math.round(b * rate); i++)
        m = Math.max(m, Math.abs(ring[i] ?? 0));
      return m;
    };
    expect(maxIn(0.3, 0.36)).toBeGreaterThan(maxIn(0.22, 0.28));
    expect(maxIn(0.02, 0.08)).toBeGreaterThan(maxIn(0.22, 0.28));
  });

  it('is deterministic', () => {
    for (const id of PHASE1_SOUND_IDS)
      expect(Array.from(synthPhase1Sound(id))).toEqual(Array.from(synthPhase1Sound(id)));
  });
});
