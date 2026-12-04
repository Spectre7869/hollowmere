/**
 * Pure Portrait_Bar rules (Req 15, 16.4, 26.3, 53): which frames show, which one is
 * enlarged, and when a frame shows video instead of its placeholder. No React, DOM, or
 * LiveKit; timestamps are passed in explicitly.
 */
import type { RemoteScreen, RemoteVideo } from './media-adapter';

/** One call connection to a remote User, as the media controller reports it. */
export interface CallConnection {
  userId: string;
  connected: boolean;
  /** All retries of this call failed while the pair is still eligible (Req 13.10). */
  failed: boolean;
  video: RemoteVideo | null;
  microphoneMuted: boolean;
}

/** A remote User's camera frame: exactly one per connected User. Its key is the User id. */
export interface CameraFrame {
  kind: 'camera';
  key: string;
  userId: string;
  /** The camera track to show, or null to show the Avatar portrait (Req 15.2). */
  video: RemoteVideo | null;
  /** Shows the muted indicator (Req 16.4). */
  microphoneMuted: boolean;
  /** Shows the connection-failed indicator (Req 13.10). */
  failed: boolean;
}

/** A remote User's Screen_Share frame (Req 53.1). Its key is `screen:{userId}`. */
export interface ScreenFrame {
  kind: 'screen';
  key: string;
  /** The sharer. */
  userId: string;
  video: RemoteVideo;
}

/** One Portrait_Bar frame. `key` is unique across both kinds. */
export type PortraitFrame = CameraFrame | ScreenFrame;

/** The frame key of `userId`'s Screen_Share frame. */
export const screenFrameKey = (userId: string): string => `screen:${userId}`;

const camera = (
  userId: string,
  video: RemoteVideo | null,
  microphoneMuted: boolean,
  failed: boolean,
): CameraFrame => ({ kind: 'camera', key: userId, userId, video, microphoneMuted, failed });

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * One camera frame per distinct remote User with a connected call, sorted by User id so
 * frames keep their places (Req 15.1). A User reachable by several calls still gets one
 * frame, built from the first connected call in input order. A User whose call failed
 * after every retry, with no connected call, also gets a frame so the connection-failed
 * indicator has somewhere to show (Req 13.10); it shows the Avatar portrait and no muted
 * indicator. Users that are only connecting or retrying get no frame, so a closed call's
 * frame leaves on the next media snapshot (Req 15.5, 15.7, 26.3).
 *
 * Each Screen_Share in `screens` (one per User; later duplicates are ignored) adds a
 * screen frame directly after its sharer's camera frame. A share whose sharer has no
 * camera frame still gets a frame, in the sharer's sorted place (Req 53.1). A share that
 * leaves `screens` loses its frame on the next snapshot (Req 53.2).
 */
export function portraitFrames(
  connections: readonly CallConnection[],
  screens: readonly RemoteScreen[] = [],
): PortraitFrame[] {
  const cameras = new Map<string, CameraFrame>();
  for (const c of connections) {
    const current = cameras.get(c.userId);
    if (c.connected) {
      if (current === undefined || current.failed) {
        cameras.set(c.userId, camera(c.userId, c.video, c.microphoneMuted, false));
      }
    } else if (c.failed && current === undefined) {
      cameras.set(c.userId, camera(c.userId, null, false, true));
    }
  }
  const shares = new Map<string, ScreenFrame>();
  for (const s of screens) {
    if (shares.has(s.userId)) continue;
    shares.set(s.userId, {
      kind: 'screen',
      key: screenFrameKey(s.userId),
      userId: s.userId,
      video: s.video,
    });
  }
  const users = [...new Set([...cameras.keys(), ...shares.keys()])].sort(byId);
  const frames: PortraitFrame[] = [];
  for (const userId of users) {
    const cam = cameras.get(userId);
    if (cam !== undefined) frames.push(cam);
    const share = shares.get(userId);
    if (share !== undefined) frames.push(share);
  }
  return frames;
}

/**
 * Clicking a normal frame enlarges it (closing any other, of either kind); clicking it
 * again restores it (Req 15.3, 15.4, 53.4). Works on frame keys.
 */
export function toggleEnlarged(enlarged: string | null, key: string): string | null {
  return enlarged === key ? null : key;
}

/** The enlarged frame closes along with it when that frame is removed (Req 15.5, 53.2). */
export function enlargedAfter(
  enlarged: string | null,
  frames: readonly PortraitFrame[],
): string | null {
  return enlarged !== null && frames.some((f) => f.key === enlarged) ? enlarged : null;
}

/**
 * No video frames for this long shows the Avatar portrait instead (Req 15.8), or the
 * "Waiting for {Name}'s screen" text on a screen frame (Req 53.3).
 */
export const VIDEO_STALL_MS = 3000;
/** How often a shown video is checked; switching back takes at most this long (Req 15.8). */
export const VIDEO_POLL_MS = 250;

/** What a frame has seen of its video element's frames. */
export interface VideoLiveness {
  /** When the latest video frame was seen, or null before the first one. */
  lastFrameAt: number | null;
  /** The latest playback progress marker (decoded frame count, else playback time). */
  marker: number | null;
}

export const INITIAL_VIDEO_LIVENESS: VideoLiveness = { lastFrameAt: null, marker: null };

/** A video frame was presented at `now` (`requestVideoFrameCallback`). */
export function videoFrameSeen(state: VideoLiveness, now: number): VideoLiveness {
  return { ...state, lastFrameAt: now };
}

/**
 * A poll read the progress `marker` at `now`. A marker that moved past the previous one
 * (or a first reading above 0) means frames arrived since the last poll; a missing or
 * invalid reading changes nothing.
 */
export function videoProgressSeen(
  state: VideoLiveness,
  marker: number | null,
  now: number,
): VideoLiveness {
  if (marker === null || !Number.isFinite(marker)) return state;
  const moved = state.marker === null ? marker > 0 : marker > state.marker;
  return { marker, lastFrameAt: moved ? now : state.lastFrameAt };
}

/**
 * Video shows once a frame has arrived and while the latest frame is under 3 s old;
 * otherwise the Avatar portrait shows, keeping the name label (Req 15.8).
 */
export function showsVideo(state: VideoLiveness, now: number): boolean {
  return state.lastFrameAt !== null && now - state.lastFrameAt < VIDEO_STALL_MS;
}
