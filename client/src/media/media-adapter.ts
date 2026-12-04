/**
 * The seam between the client media controller and LiveKit. The controller holds every
 * decision; an adapter only performs side effects and reports what it sees. Production
 * uses `LiveKitMediaAdapter`; tests use an in-memory fake.
 */
import type { InputKind, ReportedDevice } from '../arrival/mirror-state';
import type { InputPermission } from './input-device';

/** Why a camera or microphone could not be started. */
export type InputFailureReason = 'denied' | 'failed';

/** Rejection value of `applyInput` and `restartInput`. */
export class MediaInputError extends Error {
  constructor(
    readonly reason: InputFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'MediaInputError';
  }
}

/** A remote video track the Portrait_Bar can show (task 12.9). */
export interface RemoteVideo {
  attach(element: HTMLMediaElement): HTMLMediaElement;
  detach(element: HTMLMediaElement): HTMLMediaElement;
}

/**
 * A remote User's subscribed Screen_Share video (Req 52, 53). The Media_Service subscribes
 * it exactly when it subscribes that User's audio, so it reaches only call members.
 */
export interface RemoteScreen {
  userId: string;
  video: RemoteVideo;
}

/** What the adapter sees of one remote participant in the Space's LiveKit room. */
export interface RemotePeer {
  userId: string;
  /** Present in the room with every published camera and microphone track subscribed. */
  connected: boolean;
  /** The subscribed camera track while the camera is on (not muted), or null. */
  video: RemoteVideo | null;
  /** The participant's microphone is muted or not published. */
  microphoneMuted: boolean;
}

/**
 * Microphone levels measured now, as linear RMS amplitude (0 silence, 1 full scale), for
 * the Active_Speaker classifier (Req 17). Convert with `linearToDbfs`.
 */
export interface AudioLevels {
  /** The local microphone track's level; 0 when there is no track or it is muted. */
  local: number;
  /** Each remote User whose microphone audio is subscribed, by User id. */
  remote: ReadonlyMap<string, number>;
}

export type MediaConnectionState = 'connected' | 'reconnecting' | 'disconnected';

export type MediaAdapterEvent =
  /** The LiveKit room connection changed. */
  | { type: 'connection'; state: MediaConnectionState }
  /** Remote participants, publications, or subscriptions changed. */
  | { type: 'remote' }
  /** A local camera or microphone track ended or failed while in use. */
  | { type: 'input-ended'; kind: InputKind }
  /** The browser's device list changed. */
  | { type: 'devices' }
  /** The browser reported a permission change. */
  | { type: 'permission'; kind: InputKind; permission: InputPermission }
  /**
   * The local Screen_Share ended without `stopScreenShare`: the browser's own Stop-sharing
   * control ended the captured track, or the room closed (Req 52.10).
   */
  | { type: 'screen-ended' };

export interface MediaAdapter {
  on(listener: (event: MediaAdapterEvent) => void): () => void;

  /** Connects to the Space's LiveKit room with `autoSubscribe: false`; rejects on failure. */
  connect(url: string, token: string): Promise<void>;
  /** Leaves the room and stops every local track. */
  disconnect(): void;
  isConnected(): boolean;

  /**
   * Makes the device send (`enabled`) or not, on `deviceId` (null: the browser default),
   * opening or switching the track as needed and publishing it while connected. Turning a
   * device off stops sending at once. Rejects with `MediaInputError`.
   */
  applyInput(
    kind: InputKind,
    options: { deviceId: string | null; enabled: boolean },
  ): Promise<void>;
  /** Opens a fresh track on `deviceId` after a failure, left not sending. */
  restartInput(kind: InputKind, deviceId: string | null): Promise<void>;
  /** Cameras, microphones, and speakers the browser reports. */
  listDevices(): Promise<ReportedDevice[]>;
  /** Plays remote audio on `deviceId` where the browser supports choosing the output. */
  setSpeaker(deviceId: string | null): Promise<void>;

  /** Only these Users may subscribe to this User's tracks. */
  setAllowedSubscribers(userIds: readonly string[]): void;
  remotePeers(): ReadonlyMap<string, RemotePeer>;
  /** Retries a call: subscribes to every unsubscribed track of `userId`. */
  subscribePeer(userId: string): void;
  /** Sets the playback volume of `userId`'s audio, 0–1. */
  setPeerVolume(userId: string, volume: number): void;
  /**
   * Requests every remote camera video (including later ones) at no more than `max`
   * pixels, or with no limit when `max` is null (the resolution before any reduction).
   * Screen_Share video is never limited (`videoLimitApplies`, Req 52.9). Rejects when the
   * request fails, so the controller keeps the current resolution and retries.
   */
  setRemoteVideoLimit(max: { width: number; height: number } | null): Promise<void>;
  /**
   * Samples the local and remote microphone levels. Cheap and synchronous: the controller
   * calls it every tick. The local level works without a LiveKit connection.
   */
  audioLevels(): AudioLevels;

  /** The browser has `getDisplayMedia`, so a screen can be captured (Req 52.3). */
  screenShareSupported(): boolean;
  /**
   * Captures a screen with `getDisplayMedia` for video only (no audio) and publishes it as
   * a screen-share track, separate from the camera and microphone tracks, which it leaves
   * as they are (Req 52.2). Rejects with the browser's or LiveKit's error, unchanged, for
   * `classifyShareError`; on rejection nothing is published.
   */
  startScreenShare(): Promise<void>;
  /** Unpublishes and stops the local screen-share track, if any (Req 52.10). */
  stopScreenShare(): Promise<void>;
  /**
   * Reports the subscribed remote Screen_Shares, one per User, now and on every change
   * (subscribe, unsubscribe, unpublish, mute). Returns the unsubscribe function.
   */
  onRemoteScreens(listener: (screens: readonly RemoteScreen[]) => void): () => void;
}
