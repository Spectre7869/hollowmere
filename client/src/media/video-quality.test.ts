import { describe, expect, it } from 'vitest';
import {
  connectedUserCount,
  INITIAL_VIDEO_QUALITY,
  stepVideoQuality,
  videoLimitApplies,
  videoQualityResult,
  type VideoQualityState,
} from './video-quality';

describe('Screen_Share exemption (Req 32.5, 52.9)', () => {
  it('limits camera video only, never a screen track', () => {
    expect(videoLimitApplies('camera')).toBe(true);
    expect(videoLimitApplies('screen')).toBe(false);
  });

  it('counts connected Users once each, not their screens', () => {
    const peers = [
      { userId: 'a', connected: true },
      { userId: 'a', connected: true }, // a's screen reported as another entry
      { userId: 'b', connected: false },
      { userId: 'c', connected: true },
    ];
    expect(connectedUserCount(peers)).toBe(2);
  });
});

describe('stepVideoQuality', () => {
  it('requests a reduction at 9 and applies it on success', () => {
    const step = stepVideoQuality(INITIAL_VIDEO_QUALITY, 9, 0);
    expect(step.request).toBe('reduced');
    expect(stepVideoQuality(step.state, 9, 10).request).toBeNull(); // in flight
    const done = videoQualityResult(step.state, 'reduced', true, 20);
    expect(done.applied).toBe('reduced');
    expect(stepVideoQuality(done, 7, 30).request).toBeNull();
    expect(stepVideoQuality(done, 6, 30).request).toBe('full');
  });

  it('waits 1 s, 2 s, 4 s, then 15 s between failed attempts', () => {
    let state: VideoQualityState = INITIAL_VIDEO_QUALITY;
    let now = 0;
    const gaps: number[] = [];
    for (let i = 0; i < 6; i++) {
      const step = stepVideoQuality(state, 9, now);
      expect(step.request).toBe('reduced');
      state = videoQualityResult(step.state, 'reduced', false, now);
      expect(state.applied).toBe('full');
      const gap = (state.retryAt ?? 0) - now;
      gaps.push(gap);
      expect(stepVideoQuality(state, 9, now + gap - 1).request).toBeNull();
      now += gap;
    }
    expect(gaps).toEqual([1000, 2000, 4000, 15000, 15000, 15000]);
  });

  it('clears the retry when the target matches the applied resolution again', () => {
    const failed = videoQualityResult(
      stepVideoQuality(INITIAL_VIDEO_QUALITY, 9, 0).state,
      'reduced',
      false,
      0,
    );
    const step = stepVideoQuality(failed, 8, 500);
    expect(step.request).toBeNull();
    expect(step.state).toEqual(INITIAL_VIDEO_QUALITY);
  });
});
