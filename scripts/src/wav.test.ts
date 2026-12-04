import { describe, expect, it } from 'vitest';
import { WAV_HEADER_BYTES, encodeWav } from './wav';

describe('encodeWav', () => {
  it('writes a canonical 16-bit PCM header', () => {
    const result = encodeWav([0, 0.5, -0.5, 1], { sampleRate: 22050, channels: 2 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const wav = result.value;
    expect(wav.length).toBe(WAV_HEADER_BYTES + 8);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.readUInt32LE(4)).toBe(36 + 8);
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.toString('ascii', 12, 16)).toBe('fmt ');
    expect(wav.readUInt32LE(16)).toBe(16);
    expect(wav.readUInt16LE(20)).toBe(1); // PCM
    expect(wav.readUInt16LE(22)).toBe(2); // channels
    expect(wav.readUInt32LE(24)).toBe(22050);
    expect(wav.readUInt32LE(28)).toBe(22050 * 2 * 2);
    expect(wav.readUInt16LE(32)).toBe(4);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.toString('ascii', 36, 40)).toBe('data');
    expect(wav.readUInt32LE(40)).toBe(8);
  });

  it('quantizes and clamps samples', () => {
    const result = encodeWav([0, 1, -1, 2, -2]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const s = (i: number) => result.value.readInt16LE(WAV_HEADER_BYTES + i * 2);
    expect([s(0), s(1), s(2), s(3), s(4)]).toEqual([0, 32767, -32768, 32767, -32768]);
  });

  it('rejects non-finite samples and mismatched channel counts', () => {
    expect(encodeWav([0, Number.NaN]).ok).toBe(false);
    const odd = encodeWav([0, 0, 0], { channels: 2 });
    expect(odd.ok).toBe(false);
    if (!odd.ok) expect(odd.error.field).toBe('samples');
  });
});
