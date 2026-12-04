import { describe, expect, it } from 'vitest';
import type { RemoteVideo } from './media-adapter';
import {
  INITIAL_VIDEO_LIVENESS,
  VIDEO_POLL_MS,
  VIDEO_STALL_MS,
  enlargedAfter,
  portraitFrames,
  screenFrameKey,
  showsVideo,
  toggleEnlarged,
  videoFrameSeen,
  videoProgressSeen,
  type CallConnection,
} from './portrait-frames';

const track = (): RemoteVideo => ({ attach: (el) => el, detach: (el) => el });

const call = (userId: string, over: Partial<CallConnection> = {}): CallConnection => ({
  userId,
  connected: true,
  failed: false,
  video: null,
  microphoneMuted: false,
  ...over,
});

describe('portraitFrames', () => {
  it('gives one frame per distinct connected User, sorted by id (Req 15.1)', () => {
    const video = track();
    const frames = portraitFrames([
      call('c'),
      call('a', { video, microphoneMuted: true }),
      call('b', { connected: false }),
      call('a', { microphoneMuted: false }),
      call('c'),
    ]);
    expect(frames).toEqual([
      { kind: 'camera', key: 'a', userId: 'a', video, microphoneMuted: true, failed: false },
      { kind: 'camera', key: 'c', userId: 'c', video: null, microphoneMuted: false, failed: false },
    ]);
  });

  it('keeps a frame with the failure indicator for a failed call (Req 13.10)', () => {
    expect(portraitFrames([call('a', { connected: false, failed: true })])).toEqual([
      { kind: 'camera', key: 'a', userId: 'a', video: null, microphoneMuted: false, failed: true },
    ]);
    // A connected call to the same User wins over a failed one, in either order.
    for (const list of [
      [call('a', { connected: false, failed: true }), call('a')],
      [call('a'), call('a', { connected: false, failed: true })],
    ]) {
      expect(portraitFrames(list)).toEqual([
        {
          kind: 'camera',
          key: 'a',
          userId: 'a',
          video: null,
          microphoneMuted: false,
          failed: false,
        },
      ]);
    }
  });

  it('has no frames without calls, so the bar hides (Req 15.7)', () => {
    expect(portraitFrames([])).toEqual([]);
    expect(portraitFrames([call('a', { connected: false })])).toEqual([]);
  });
});

describe('Screen_Share frames (Req 53.1)', () => {
  it('places each screen frame directly after the sharer camera frame, keyed screen:{id}', () => {
    const sa = track();
    const sc = track();
    const sd = track();
    const frames = portraitFrames(
      [call('d'), call('a'), call('b'), call('c')],
      // Unsorted input; a duplicate share for 'a' is ignored.
      [
        { userId: 'c', video: sc },
        { userId: 'a', video: sa },
        { userId: 'd', video: sd },
        { userId: 'a', video: track() },
      ],
    );
    expect(frames.map((f) => `${f.kind}:${f.key}`)).toEqual([
      'camera:a',
      'screen:screen:a',
      'camera:b',
      'camera:c',
      'screen:screen:c',
      'camera:d',
      'screen:screen:d',
    ]);
    expect(frames[1]).toEqual({ kind: 'screen', key: screenFrameKey('a'), userId: 'a', video: sa });
    // Keys are unique across both kinds.
    expect(new Set(frames.map((f) => f.key)).size).toBe(frames.length);
  });

  it('gives a share with no camera frame its own frame in the sharer sorted place', () => {
    const frames = portraitFrames([call('a'), call('c')], [{ userId: 'b', video: track() }]);
    expect(frames.map((f) => f.key)).toEqual(['a', 'screen:b', 'c']);
  });
});

describe('enlarged frame', () => {
  const frames = portraitFrames([call('a'), call('b')]);

  it('enlarges one frame at a time and restores it on a second click (Req 15.3, 15.4)', () => {
    expect(toggleEnlarged(null, 'a')).toBe('a');
    expect(toggleEnlarged('a', 'b')).toBe('b');
    expect(toggleEnlarged('b', 'b')).toBeNull();
  });

  it('closes when its frame is removed (Req 15.5)', () => {
    expect(enlargedAfter('a', frames)).toBe('a');
    expect(enlargedAfter('z', frames)).toBeNull();
    expect(enlargedAfter(null, frames)).toBeNull();
  });

  it('keeps one enlarged frame across camera and screen frames (Req 53.4)', () => {
    let enlarged = toggleEnlarged(null, 'a');
    enlarged = toggleEnlarged(enlarged, screenFrameKey('a'));
    expect(enlarged).toBe('screen:a');
    enlarged = toggleEnlarged(enlarged, 'b');
    expect(enlarged).toBe('b');
    enlarged = toggleEnlarged(enlarged, screenFrameKey('a'));
    expect(toggleEnlarged(enlarged, screenFrameKey('a'))).toBeNull();
  });

  it('closes an enlarged screen frame on the snapshot that removes it (Req 53.2)', () => {
    const shared = portraitFrames([call('a')], [{ userId: 'a', video: track() }]);
    expect(enlargedAfter('screen:a', shared)).toBe('screen:a');
    // The share ends: the next snapshot has the camera frame only.
    const ended = portraitFrames([call('a')], []);
    expect(enlargedAfter('screen:a', ended)).toBeNull();
    // The camera frame staying does not keep the screen enlarged, and vice versa.
    expect(enlargedAfter('a', ended)).toBe('a');
    const cameraGone = portraitFrames([], [{ userId: 'a', video: track() }]);
    expect(enlargedAfter('a', cameraGone)).toBeNull();
    expect(enlargedAfter('screen:a', cameraGone)).toBe('screen:a');
  });
});

describe('video liveness (Req 15.8)', () => {
  it('shows the Avatar portrait until the first frame, then video', () => {
    expect(showsVideo(INITIAL_VIDEO_LIVENESS, 0)).toBe(false);
    expect(showsVideo(videoFrameSeen(INITIAL_VIDEO_LIVENESS, 100), 100)).toBe(true);
  });

  it('switches to the portrait after 3 s without frames and back when frames resume', () => {
    let s = videoFrameSeen(INITIAL_VIDEO_LIVENESS, 1000);
    expect(showsVideo(s, 1000 + VIDEO_STALL_MS - 1)).toBe(true);
    expect(showsVideo(s, 1000 + VIDEO_STALL_MS)).toBe(false);
    s = videoFrameSeen(s, 9000);
    expect(showsVideo(s, 9000)).toBe(true);
    // Polling every VIDEO_POLL_MS switches back well within 1 s.
    expect(VIDEO_POLL_MS).toBeLessThan(1000);
  });

  it('counts a frame when the progress marker moves, polled with explicit timestamps', () => {
    let s = videoProgressSeen(INITIAL_VIDEO_LIVENESS, 0, 0);
    expect(showsVideo(s, 0)).toBe(false);
    s = videoProgressSeen(s, 12, 250);
    expect(s).toEqual({ marker: 12, lastFrameAt: 250 });
    // A stalled marker keeps the old timestamp until 3 s pass.
    for (let t = 500; t < 250 + VIDEO_STALL_MS; t += VIDEO_POLL_MS) {
      s = videoProgressSeen(s, 12, t);
      expect(showsVideo(s, t)).toBe(true);
    }
    s = videoProgressSeen(s, 12, 250 + VIDEO_STALL_MS);
    expect(showsVideo(s, 250 + VIDEO_STALL_MS)).toBe(false);
    s = videoProgressSeen(s, 13, 4000);
    expect(showsVideo(s, 4000)).toBe(true);
  });

  it('ignores missing or invalid readings, and a first reading above 0 counts', () => {
    const s = videoProgressSeen(INITIAL_VIDEO_LIVENESS, null, 10);
    expect(s).toBe(INITIAL_VIDEO_LIVENESS);
    expect(videoProgressSeen(s, Number.NaN, 10)).toBe(s);
    expect(videoProgressSeen(s, 5, 10)).toEqual({ marker: 5, lastFrameAt: 10 });
  });
});
