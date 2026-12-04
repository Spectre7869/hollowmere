import { describe, expect, it } from 'vitest';
import { FADE_OUT_MS, fadeVolume, nextPeerVolume } from './peer-volume';

const DR = 4.5;
const at = (distance: number, now: number, privateCall = false) => ({
  distance,
  privateCall,
  disconnectRadius: DR,
  now,
});

describe('nextPeerVolume', () => {
  it('follows volumeFor inside Disconnect_Radius (Req 14.2–14.4)', () => {
    expect(nextPeerVolume(undefined, at(0.5, 0)).volume).toBe(100);
    expect(nextPeerVolume(undefined, at(2.75, 0)).volume).toBeCloseTo(50, 6);
    expect(nextPeerVolume(undefined, at(DR, 0)).volume).toBe(0);
  });

  it('plays Private_Area_Call participants at 100% at any distance (Req 14.7, 14.8)', () => {
    const faded = { volume: 0, fade: { from: 40, startedAt: 0 } };
    expect(nextPeerVolume(faded, at(9, 1000, true))).toEqual({ volume: 100, fade: null });
  });

  it('fades linearly from the last volume to silence over 500 ms past the radius (Req 13.2)', () => {
    const before = nextPeerVolume(undefined, at(1, 0));
    expect(before.volume).toBe(100);
    const start = nextPeerVolume(before, at(8, 100));
    expect(start).toEqual({ volume: 100, fade: { from: 100, startedAt: 100 } });
    expect(nextPeerVolume(start, at(8, 100 + FADE_OUT_MS / 2)).volume).toBeCloseTo(50, 6);
    expect(nextPeerVolume(start, at(8, 100 + FADE_OUT_MS)).volume).toBe(0);
    expect(nextPeerVolume(start, at(8, 5000)).volume).toBe(0);
  });

  it('cancels the fade when the peer comes back inside the radius', () => {
    const fading = nextPeerVolume({ volume: 60, fade: null }, at(5, 0));
    expect(nextPeerVolume(fading, at(2.75, 200))).toEqual({ volume: 50, fade: null });
  });

  it('plays an unknown distance silent', () => {
    expect(nextPeerVolume(undefined, at(Number.NaN, 0)).volume).toBe(0);
  });
});

describe('fadeVolume', () => {
  it('is the start value before the fade and 0 after it', () => {
    expect(fadeVolume(80, 100, 50)).toBe(80);
    expect(fadeVolume(80, 100, 100 + FADE_OUT_MS * 2)).toBe(0);
  });
});
