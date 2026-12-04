/**
 * Per-peer playback volume (Req 13.2, 14.1–14.8). Pure, with explicit timestamps.
 *
 * - Private_Area_Call participants play at 100% at any distance (Req 14.7, 14.8).
 * - Otherwise the volume is `volumeFor(d, disconnectRadius)`, with d the distance between
 *   the drawn Avatar centers (Req 14.1–14.5).
 * - Once d exceeds Disconnect_Radius, the volume fades linearly from the last applied
 *   value to 0 over `FADE_OUT_MS` (Req 13.2), so a jump past the radius (a snap or a
 *   large step) never cuts the audio at once. Coming back inside cancels the fade.
 */
import { volumeFor } from '@hollowmere/shared';

/** Length of the linear fade to silence past Disconnect_Radius (Req 13.2). */
export const FADE_OUT_MS = 500;

export interface PeerVolumeState {
  /** The volume to play, 0–100. */
  volume: number;
  /** Set while fading out past Disconnect_Radius: the starting volume and time. */
  fade: { from: number; startedAt: number } | null;
}

export interface PeerVolumeInput {
  /** Distance between the drawn Avatar centers, in Tiles. */
  distance: number;
  /** Both Users are in the same Private_Area_Call. */
  privateCall: boolean;
  disconnectRadius: number;
  now: number;
}

/** Linear fade from `from` at `startedAt` to 0 at `startedAt + FADE_OUT_MS`. */
export function fadeVolume(from: number, startedAt: number, now: number): number {
  const t = (now - startedAt) / FADE_OUT_MS;
  if (t <= 0) return from;
  if (t >= 1) return 0;
  return from * (1 - t);
}

export function nextPeerVolume(
  previous: PeerVolumeState | undefined,
  input: PeerVolumeInput,
): PeerVolumeState {
  if (input.privateCall) return { volume: 100, fade: null };
  if (!(input.distance > input.disconnectRadius)) {
    return { volume: volumeFor(input.distance, input.disconnectRadius), fade: null };
  }
  const fade = previous?.fade ?? { from: previous?.volume ?? 0, startedAt: input.now };
  return { volume: fadeVolume(fade.from, fade.startedAt, input.now), fade };
}
