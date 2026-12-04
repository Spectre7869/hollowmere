/**
 * Microphone level meters for the Active_Speaker indicator (Req 17), on the Web Audio API.
 * One `AnalyserNode` per metered track reads the latest time-domain window on demand, so a
 * reading reflects the last ~43 ms of audio (2048 samples at 48 kHz) whenever the media
 * controller ticks. Analysers are not connected to the output, so nothing plays twice.
 *
 * Levels are measured here rather than taken from LiveKit's `Participant.audioLevel`:
 * that value comes from the SFU's speaker updates, which are sent only when the speaker
 * ordering changes, are smoothed server-side, and need a connection, so it can neither
 * meet the 100 ms onset and 300 ms display limits nor work for the local microphone with
 * no peers. The analyser reads the actual samples, for the local track and for each
 * subscribed remote track alike.
 */
import { rmsAmplitude } from '@hollowmere/shared';

const FFT_SIZE = 2048;

const makeBuffer = () => new Float32Array(FFT_SIZE);

interface Meter {
  track: MediaStreamTrack;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  buffer: ReturnType<typeof makeBuffer>;
}

export class AudioMeters {
  private ctx: AudioContext | null = null;
  private readonly meters = new Map<string, Meter>();
  private readonly undo: Array<() => void> = [];
  private unsupported = false;

  /**
   * The RMS level (0–1) of `track` under `key`, metering it from now on. A different
   * track under the same key (a device switch) replaces the old meter. Returns 0 without
   * a track, a live track, or Web Audio.
   */
  level(key: string, track: MediaStreamTrack | undefined): number {
    if (track === undefined || track.readyState !== 'live') {
      this.remove(key);
      return 0;
    }
    let meter = this.meters.get(key);
    if (meter !== undefined && meter.track !== track) {
      this.remove(key);
      meter = undefined;
    }
    meter ??= this.create(key, track);
    if (meter === undefined) return 0;
    meter.analyser.getFloatTimeDomainData(meter.buffer);
    return rmsAmplitude(meter.buffer);
  }

  /** Stops metering every key not in `keep`. */
  retain(keep: ReadonlySet<string>): void {
    for (const key of [...this.meters.keys()]) if (!keep.has(key)) this.remove(key);
  }

  close(): void {
    for (const key of [...this.meters.keys()]) this.remove(key);
    for (const fn of this.undo.splice(0)) fn();
    if (this.ctx !== null) void this.ctx.close().catch(() => undefined);
    this.ctx = null;
  }

  private remove(key: string): void {
    const meter = this.meters.get(key);
    if (meter === undefined) return;
    this.meters.delete(key);
    meter.source.disconnect();
    meter.analyser.disconnect();
  }

  private create(key: string, track: MediaStreamTrack): Meter | undefined {
    const ctx = this.context();
    if (ctx === null) return undefined;
    try {
      const source = ctx.createMediaStreamSource(new MediaStream([track]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      source.connect(analyser);
      const meter: Meter = {
        track,
        source,
        analyser,
        buffer: makeBuffer(),
      };
      this.meters.set(key, meter);
      return meter;
    } catch {
      return undefined;
    }
  }

  /** The shared AudioContext, resumed now and on the next click or key press if needed. */
  private context(): AudioContext | null {
    if (this.ctx !== null) return this.ctx;
    const Ctor = globalThis.AudioContext;
    if (this.unsupported || typeof Ctor !== 'function') {
      this.unsupported = true;
      return null;
    }
    const ctx = new Ctor();
    this.ctx = ctx;
    // The User clicked Join, so this normally runs; otherwise the next gesture resumes it.
    void ctx.resume().catch(() => undefined);
    if (typeof window !== 'undefined') {
      const resume = () => {
        if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      };
      window.addEventListener('pointerdown', resume);
      window.addEventListener('keydown', resume);
      this.undo.push(() => {
        window.removeEventListener('pointerdown', resume);
        window.removeEventListener('keydown', resume);
      });
    }
    return ctx;
  }
}
