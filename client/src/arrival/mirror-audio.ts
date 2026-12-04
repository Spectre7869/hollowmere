/**
 * Web Audio for the Seance_Mirror: the microphone level meter (Req 4.2) and the speaker
 * test tone (Req 4.3). The tone is synthesized with an oscillator, so no audio file is
 * requested.
 *
 * Output routing (Req 4.3): the tone goes into a `MediaStreamAudioDestinationNode` whose
 * stream plays in an `<audio>` element, and the element's `setSinkId` picks the speaker.
 * `HTMLMediaElement.setSinkId` is supported by Chromium and Firefox (116+), while
 * `AudioContext.setSinkId` is Chromium-only, so the element route reaches more browsers.
 * Where `setSinkId` is missing (Safari) the tone plays through the default output.
 */

/** Meter sampling period: 50 ms is 20 updates per second (Req 4.2 needs at least 10). */
export const METER_INTERVAL_MS = 50;
/** Test tone length in seconds (Req 4.3: 1–3 s). */
export const TEST_TONE_SECONDS = 1.5;
/** Peak tone gain as a fraction of full scale (Req 4.3: at most 50%). */
export const TEST_TONE_GAIN = 0.3;
/** Two-note chime, C5 then E5, each half of the tone. */
export const TEST_TONE_NOTES_HZ: readonly number[] = [523.25, 659.25];

/** Quietest input shown above zero, in dBFS. */
const METER_FLOOR_DB = -60;

/**
 * Level 0–1 from time-domain samples in [-1, 1]: RMS on a -60…0 dBFS scale, so louder input
 * always reads higher than quieter input until full scale (Req 4.2).
 */
export function meterLevel(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    sum += s * s;
  }
  const rms = Math.sqrt(sum / samples.length);
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB));
}

/** A running level meter on one microphone stream. */
export interface LevelMeter {
  /** Current level, 0–1. */
  read(): number;
  close(): void;
}

/** The audio side of the Seance_Mirror, generic over the browser's stream type. */
export interface MirrorAudio<S> {
  meter(stream: S): LevelMeter | null;
  /** Plays the test tone through `sinkId` (or the default output); resolves when it ends. */
  playTone(sinkId: string | null): Promise<void>;
  /** Closes the AudioContext. */
  close(): void;
}

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

/** `MirrorAudio` over the Web Audio API; the AudioContext is created on first use. */
export function createWebAudio(): MirrorAudio<MediaStream> | null {
  const Ctor = globalThis.AudioContext;
  if (typeof Ctor !== 'function') return null;
  let ctx: AudioContext | null = null;
  const context = (): AudioContext => {
    ctx ??= new Ctor();
    // The User reached the mirror by clicking Continue, so resuming is allowed.
    void ctx.resume().catch(() => undefined);
    return ctx;
  };

  return {
    meter(stream) {
      if (stream.getAudioTracks().length === 0) return null;
      const c = context();
      const source = c.createMediaStreamSource(stream);
      const analyser = c.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      return {
        read() {
          analyser.getFloatTimeDomainData(buffer);
          return meterLevel(buffer);
        },
        close() {
          source.disconnect();
          analyser.disconnect();
        },
      };
    },

    async playTone(sinkId) {
      const c = context();
      await c.resume().catch(() => undefined);
      const gain = c.createGain();
      const t0 = c.currentTime + 0.02;
      const end = t0 + TEST_TONE_SECONDS;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(TEST_TONE_GAIN, t0 + 0.03);
      gain.gain.setValueAtTime(TEST_TONE_GAIN, end - 0.08);
      gain.gain.linearRampToValueAtTime(0, end);

      let element: SinkAudio | null = null;
      if (sinkId !== null && sinkId !== '' && typeof Audio === 'function') {
        const candidate: SinkAudio = new Audio();
        if (typeof candidate.setSinkId === 'function') {
          const dest = c.createMediaStreamDestination();
          gain.connect(dest);
          candidate.srcObject = dest.stream;
          // An unknown sink keeps the element on the default output.
          await candidate.setSinkId(sinkId).catch(() => undefined);
          element = candidate;
        }
      }
      if (element === null) gain.connect(c.destination);

      const half = TEST_TONE_SECONDS / TEST_TONE_NOTES_HZ.length;
      const oscillators = TEST_TONE_NOTES_HZ.map((hz, i) => {
        const osc = c.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = hz;
        osc.connect(gain);
        osc.start(t0 + i * half);
        osc.stop(t0 + (i + 1) * half);
        return osc;
      });
      // If the element cannot play, fall back to the default output.
      if (element !== null) await element.play().catch(() => gain.connect(c.destination));
      await new Promise<void>((resolve) => {
        oscillators[oscillators.length - 1]!.onended = () => resolve();
      });
      gain.disconnect();
      if (element !== null) {
        element.pause();
        element.srcObject = null;
      }
    },

    close() {
      if (ctx !== null) void ctx.close().catch(() => undefined);
      ctx = null;
    },
  };
}
