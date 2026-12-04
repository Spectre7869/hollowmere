/**
 * WAV writer for pre-generated sounds (Req 29.1, 29.3).
 * Writes 16-bit little-endian PCM in a canonical 44-byte RIFF header with no
 * metadata chunks, so the same samples always produce the same bytes.
 */
import { err, ok, type Result } from '@hollowmere/shared';

export interface WavOptions {
  /** Samples per second per channel. Default 44100. */
  sampleRate?: number;
  /** Interleaved channel count. Default 1 (mono). */
  channels?: number;
}

export const WAV_HEADER_BYTES = 44;

/**
 * Encodes interleaved float samples in [-1, 1] as 16-bit PCM. Values outside
 * the range are clamped. Non-finite samples are rejected.
 */
export function encodeWav(samples: ArrayLike<number>, options: WavOptions = {}): Result<Buffer> {
  const sampleRate = options.sampleRate ?? 44100;
  const channels = options.channels ?? 1;
  if (!Number.isInteger(sampleRate) || sampleRate < 1) {
    return err('sampleRate', `sample rate must be a positive integer, got ${sampleRate}`);
  }
  if (!Number.isInteger(channels) || channels < 1 || channels > 8) {
    return err('channels', `channel count must be an integer from 1 to 8, got ${channels}`);
  }
  if (samples.length % channels !== 0) {
    return err(
      'samples',
      `sample count ${samples.length} is not a multiple of ${channels} channels`,
    );
  }

  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const out = Buffer.alloc(WAV_HEADER_BYTES + dataBytes);

  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + dataBytes, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16); // fmt chunk size
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * channels * bytesPerSample, 28); // byte rate
  out.writeUInt16LE(channels * bytesPerSample, 32); // block align
  out.writeUInt16LE(16, 34); // bits per sample
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    if (!Number.isFinite(s)) return err(`samples[${i}]`, `sample is not a finite number`);
    const clamped = Math.max(-1, Math.min(1, s));
    const value = Math.round(clamped < 0 ? clamped * 32768 : clamped * 32767);
    out.writeInt16LE(value, WAV_HEADER_BYTES + i * bytesPerSample);
  }
  return ok(out);
}
