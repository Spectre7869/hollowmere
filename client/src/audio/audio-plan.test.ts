import { describe, expect, it } from 'vitest';
import {
  AMBIENT_FADE_IN_MAX_S,
  AMBIENT_FADE_IN_MIN_S,
  AMBIENT_FADE_OUT_MAX_S,
  AMBIENT_FADE_OUT_MIN_S,
  DEFAULT_SOUND_CAP,
  DEFAULT_VOLUME,
  LIGHTS_ON_MIN_FADE_IN_S,
  gainAt,
  planAmbientFadeIn,
  planAmbientFadeOut,
  planUiSound,
  soundGain,
} from './audio-plan';

describe('audio plans (Req 27.4, 28.3, 28.4, 28.6)', () => {
  it('defaults to 40% volume', () => {
    expect(DEFAULT_VOLUME).toBe(0.4);
    expect(soundGain('chat-ping')).toBe(0.4);
  });

  it('never exceeds the per-sound cap, whatever the requested volume', () => {
    for (const v of [0.5, 1, 7, Infinity, NaN])
      expect(soundGain('wax-seal', v)).toBeLessThanOrEqual(0.4);
    expect(soundGain('unknown-sound', 1)).toBe(DEFAULT_SOUND_CAP);
    expect(soundGain('chat-ping', -1)).toBe(0);
  });

  it('fades ambient in from 0 to the target over 2 to 5 s without ever decreasing', () => {
    const ramp = planAmbientFadeIn(10, 0, { lightsOn: false });
    expect(ramp.startValue).toBe(0);
    expect(ramp.endValue).toBe(0.4);
    const d = ramp.endTime - ramp.startTime;
    expect(d).toBeGreaterThanOrEqual(AMBIENT_FADE_IN_MIN_S);
    expect(d).toBeLessThanOrEqual(AMBIENT_FADE_IN_MAX_S);
    let last = -1;
    for (let t = 10; t <= 16; t += 0.25) {
      const g = gainAt(ramp, t);
      expect(g).toBeGreaterThanOrEqual(last);
      last = g;
    }
    // Out-of-range requested durations are clamped.
    for (const asked of [0.1, 60]) {
      const r = planAmbientFadeIn(0, 0, { lightsOn: false }, asked);
      expect(r.endTime).toBeGreaterThanOrEqual(AMBIENT_FADE_IN_MIN_S);
      expect(r.endTime).toBeLessThanOrEqual(AMBIENT_FADE_IN_MAX_S);
    }
  });

  it('fades ambient out from its current level to 0 over 0.5 to 2 s', () => {
    const level = gainAt(planAmbientFadeIn(0, 0, { lightsOn: false }), 1);
    const ramp = planAmbientFadeOut(1, level);
    expect(ramp.startValue).toBeCloseTo(level);
    expect(ramp.endValue).toBe(0);
    const d = ramp.endTime - ramp.startTime;
    expect(d).toBeGreaterThanOrEqual(AMBIENT_FADE_OUT_MIN_S);
    expect(d).toBeLessThanOrEqual(AMBIENT_FADE_OUT_MAX_S);
    for (const asked of [0, 30]) {
      const r = planAmbientFadeOut(0, 0.4, asked);
      expect(r.endTime).toBeGreaterThanOrEqual(AMBIENT_FADE_OUT_MIN_S);
      expect(r.endTime).toBeLessThanOrEqual(AMBIENT_FADE_OUT_MAX_S);
    }
  });

  it('starts every UI sound from silence, with at least 500 ms of fade-in in Lights_On_Mode', () => {
    const calm = planUiSound(5, 'dm-letter', { lightsOn: true });
    expect(calm.startValue).toBe(0);
    expect(calm.endTime - calm.startTime).toBeGreaterThanOrEqual(LIGHTS_ON_MIN_FADE_IN_S);
    expect(calm.endValue).toBeLessThanOrEqual(0.4);
    const normal = planUiSound(5, 'dm-letter', { lightsOn: false });
    expect(normal.startValue).toBe(0);
    expect(normal.endTime).toBeGreaterThan(normal.startTime);
    expect(normal.endValue).toBeLessThanOrEqual(0.4);
  });

  it('applies Lights_On_Mode to the ambient fade-in too', () => {
    const r = planAmbientFadeIn(0, 0, { lightsOn: true });
    expect(r.endTime - r.startTime).toBeGreaterThanOrEqual(LIGHTS_ON_MIN_FADE_IN_S);
  });
});
