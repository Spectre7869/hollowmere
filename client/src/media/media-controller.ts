/**
 * The client media controller (Req 13.2, 13.10, 13.11, 14, 16). It joins the Space's
 * LiveKit room through a `MediaAdapter`, publishes the camera and microphone with the
 * Seance_Mirror's devices and on/off states, and runs the pure decision modules on a
 * `MEDIA_TICK_MS` timer with explicit timestamps:
 *
 * - `input-device`: mic and camera toggles, permission-denied and device-failure handling.
 * - `call-retry`: Proximity_Call retries, gated by the Media_Service's desired peer set.
 * - `room-call`: Private_Area_Call retries (Req 18.10). While the local Presence is inside a
 *   Private_Area, every desired peer is a co-member, and those peers follow this rule (3
 *   retries 2 s apart, then a room-level error with Try again) instead of `call-retry`.
 * - `peer-volume`: per-peer volume from drawn positions, with the 500 ms fade-out.
 * - `speaker` (shared): the Active_Speaker classifier (Req 17), fed every tick with the
 *   adapter's microphone levels for the local User (while the mic is on) and for each
 *   connected desired peer whose mic is not muted. A User who mutes or leaves the call has
 *   no level and clears at once (Req 17.7). The set is in the snapshot (Portrait_Bar glow)
 *   and goes out as `media:speaking` (World_Renderer candle flame).
 *
 * - Screen_Share (Req 52): `startScreenShare` and `stopScreenShare` drive one local share
 *   (`screen-share.ts` names each start failure); remote shares come from the adapter's
 *   `onRemoteScreens`. Shares never count toward the video-quality peer count.
 *
 * It has no Phaser or React dependency. The World chrome reads `getSnapshot()` (a React
 * external store) and calls `toggle` and `selectDevice`; messages go out as `media:notice`
 * bus events. The User's mic and camera states and devices are held here, not per call, so
 * every new call gets them without the User toggling again (Req 16.7).
 *
 * Without LiveKit (no token because the server runs with `HOLLOWMERE_MEDIA=off`, no URL,
 * or a failed connection) the World keeps working: one notice says voice and video are
 * unavailable, and each desired peer's retries try to connect again in the background.
 */
import {
  activeSpeakers,
  DEFAULT_PROXIMITY_CONFIG,
  linearToDbfs,
  REDUCED_VIDEO_MAX,
  stepSpeakers,
  tileCenter,
  type SpeakerState,
} from '@hollowmere/shared';
import {
  DEVICE_NOUNS,
  INPUT_KINDS,
  MEDIA_KINDS,
  type InputKind,
  type MediaDeviceEntry,
  type MediaKind,
  type MediaSelection,
  type ReportedDevice,
} from '../arrival/mirror-state';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';
import type { DrawnPosition } from '../drawn-positions';
import { failedPeers, stepCalls, type CallTable } from './call-retry';
import {
  initialInputState,
  inputReducer,
  recoveryDeviceId,
  type InputCommand,
  type InputEvent,
  type InputState,
} from './input-device';
import {
  MediaInputError,
  type MediaAdapter,
  type RemoteScreen,
  type RemoteVideo,
} from './media-adapter';
import { nextPeerVolume, type PeerVolumeState } from './peer-volume';
import { SHARE_ERROR_MESSAGES, shareErrorMessage } from './screen-share';
import {
  connectedUserCount,
  INITIAL_VIDEO_QUALITY,
  stepVideoQuality,
  videoQualityResult,
  type VideoQualityState,
} from './video-quality';
import {
  ROOM_CALL_OUTSIDE,
  retryRoomCall,
  roomCallFailed,
  stepRoomCall,
  type RoomCallState,
} from './room-call';

/** How often volumes, retries, and device recovery are advanced (≤100 ms, Req 14.6). */
export const MEDIA_TICK_MS = 50;

export const MEDIA_UNAVAILABLE_MESSAGE =
  'Voice and video are unavailable right now. You can still explore and chat.';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Microphone unavailable: permission was denied." (Req 16.5) */
export function permissionDeniedMessage(kind: InputKind): string {
  return `${capitalize(DEVICE_NOUNS[kind])} unavailable: permission was denied.`;
}

/** Names the device that could not be restarted within 5 s (Req 16.8). */
export function deviceFailedMessage(kind: InputKind, label: string | null): string {
  const noun = DEVICE_NOUNS[kind];
  const device = label === null ? capitalize(noun) : `${capitalize(noun)} "${label}"`;
  return `${device} stopped working, so the ${noun} is off. Turn it on again when it is ready.`;
}

export type MediaAvailability = 'waiting' | 'connecting' | 'connected' | 'unavailable';

export interface InputView {
  /** Sending; the toggle shows the on icon. */
  on: boolean;
  /** Set off after a device failure; only the toggle turns it on again. */
  latched: boolean;
  /** A failed device is being restarted. */
  recovering: boolean;
}

export interface PeerMediaView {
  userId: string;
  connected: boolean;
  /** All 3 retries failed while the pair is still eligible (Req 13.10). */
  failed: boolean;
  video: RemoteVideo | null;
  microphoneMuted: boolean;
}

export interface MediaSnapshot {
  availability: MediaAvailability;
  microphone: InputView;
  camera: InputView;
  selected: Readonly<Record<MediaKind, string | null>>;
  devices: Readonly<Record<MediaKind, readonly MediaDeviceEntry[]>>;
  /** One entry per desired peer, sorted by User id. */
  peers: readonly PeerMediaView[];
  /** Active_Speakers among the local User and its connected peers (Req 17). */
  speaking: ReadonlySet<string>;
  /** The Private_Area_Call could not connect after 3 retries; show Try again (Req 18.10). */
  roomCallFailed: boolean;
  /** The local User's Screen_Share is published (Req 52.2, 52.10). */
  sharing: boolean;
  /** The screen picker is open: a Screen_Share start is in progress, nothing published yet. */
  shareStarting: boolean;
  /** The browser has `getDisplayMedia`; otherwise the share control is disabled (Req 52.3). */
  shareSupported: boolean;
  /** Subscribed remote Screen_Shares of desired peers, sorted by User id (Req 53). */
  screens: readonly RemoteScreen[];
}

/** Local Screen_Share progress: the picker is open while `starting`. */
type ShareState = 'idle' | 'starting' | 'sharing';

export interface MediaTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface MediaControllerOptions {
  adapter: MediaAdapter;
  bus: EventBus<ClientEvents>;
  localUserId: string;
  /** The Seance_Mirror's devices and states, or null to start with everything off. */
  selection: MediaSelection | null;
  /** LiveKit URL from the build config, or null when media is not configured. */
  liveKitUrl: string | null;
  /** Drawn Avatar positions in Tiles (top-left). */
  positions: { get(userId: string): DrawnPosition | undefined };
  now?: () => number;
  timers?: MediaTimers;
  disconnectRadius?: number;
}

interface KnownPresence {
  col: number;
  row: number;
  inPrivateAreaId: string;
}

const DEFAULT_TIMERS: MediaTimers = {
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

const inputView = (state: InputState): InputView => ({
  on: state.on,
  latched: state.latched,
  recovering: state.recovery !== null,
});

const sameInput = (a: InputView, b: InputView) =>
  a.on === b.on && a.latched === b.latched && a.recovering === b.recovering;

const sameScreens = (a: readonly RemoteScreen[], b: readonly RemoteScreen[]) =>
  a.length === b.length && a.every((s, i) => s.userId === b[i]?.userId && s.video === b[i]?.video);

const samePeers = (a: readonly PeerMediaView[], b: readonly PeerMediaView[]) =>
  a.length === b.length &&
  a.every((p, i) => {
    const q = b[i];
    return (
      q !== undefined &&
      p.userId === q.userId &&
      p.connected === q.connected &&
      p.failed === q.failed &&
      p.video === q.video &&
      p.microphoneMuted === q.microphoneMuted
    );
  });

export class MediaController {
  private readonly adapter: MediaAdapter;
  private readonly now: () => number;
  private readonly timers: MediaTimers;
  private readonly disconnectRadius: number;
  private readonly unsubscribers: Unsubscribe[] = [];
  private interval: unknown = null;
  private stopped = false;

  private input: Record<InputKind, InputState>;
  private readonly selected: Record<MediaKind, string | null>;
  private devices: Record<MediaKind, readonly MediaDeviceEntry[]> = {
    camera: [],
    microphone: [],
    speaker: [],
  };
  /** Every device label seen, so a device that vanished can still be named. */
  private readonly labels = new Map<string, string>();
  /** Per-kind queue, so adapter calls for one device run in order. */
  private readonly queues: Record<InputKind, Promise<void>> = {
    camera: Promise.resolve(),
    microphone: Promise.resolve(),
  };

  private desired: string[] = [];
  private calls: CallTable = new Map();
  private roomCall: RoomCallState = ROOM_CALL_OUTSIDE;
  /** Desired peers whose call was connected at the last tick. */
  private connectedPeers: ReadonlySet<string> = new Set();
  private readonly volumes = new Map<string, PeerVolumeState>();
  private readonly appliedVolumes = new Map<string, number>();
  private readonly presences = new Map<string, KnownPresence>();

  private videoQuality: VideoQualityState = INITIAL_VIDEO_QUALITY;

  private speakers = new Map<string, SpeakerState>();
  private speaking: ReadonlySet<string> = new Set();

  private share: ShareState = 'idle';
  /** `stopScreenShare` was called while the picker was open. */
  private stopAfterStart = false;
  private remoteScreens: readonly RemoteScreen[] = [];

  private token: string | null = null;
  private connecting = false;
  private availability: MediaAvailability = 'waiting';
  private unavailableNoticeShown = false;

  private snapshot: MediaSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly options: MediaControllerOptions) {
    this.adapter = options.adapter;
    this.now = options.now ?? (() => performance.now());
    this.timers = options.timers ?? DEFAULT_TIMERS;
    this.disconnectRadius = options.disconnectRadius ?? DEFAULT_PROXIMITY_CONFIG.disconnectRadius;
    const selection = options.selection;
    this.input = {
      camera: initialInputState(selection?.cameraOn ?? false),
      microphone: initialInputState(selection?.microphoneOn ?? false),
    };
    this.selected = {
      camera: selection?.cameraId ?? null,
      microphone: selection?.microphoneId ?? null,
      speaker: selection?.speakerId ?? null,
    };
    this.snapshot = this.buildSnapshot();
  }

  /** Subscribes to the bus and the adapter, opens the chosen devices, and starts ticking. */
  start(): void {
    if (this.stopped || this.interval !== null) return;
    const { bus } = this.options;
    this.unsubscribers.push(
      this.adapter.on((event) => {
        if (this.stopped) return;
        switch (event.type) {
          case 'connection':
            this.onConnection(event.state);
            break;
          case 'remote':
            this.tick(this.now());
            break;
          case 'input-ended':
            this.dispatch(event.kind, { type: 'failed', now: this.now() });
            break;
          case 'devices':
            void this.refreshDevices();
            break;
          case 'permission':
            this.dispatch(event.kind, { type: 'permission', permission: event.permission });
            break;
          case 'screen-ended':
            // The browser's Stop-sharing control or a closed room: idle at once (Req 52.10).
            if (this.share === 'sharing') {
              this.share = 'idle';
              this.publish();
            }
            break;
        }
      }),
      this.adapter.onRemoteScreens((screens) => {
        if (this.stopped) return;
        this.remoteScreens = screens;
        this.publish();
      }),
      bus.on('media:token', ({ token }) => {
        this.token = token;
        this.connect();
      }),
      bus.on('media:peers', ({ peers }) => this.setDesired(peers)),
      bus.on('presence:local', ({ presence }) => this.rememberPresence(presence)),
      bus.on('presence:remote', ({ presence }) => this.rememberPresence(presence)),
      bus.on('presence:removed', ({ userId }) => {
        this.presences.delete(userId);
        this.volumes.delete(userId);
        this.appliedVolumes.delete(userId);
      }),
    );
    void this.refreshDevices();
    void this.adapter.setSpeaker(this.selected.speaker).catch(() => undefined);
    for (const kind of INPUT_KINDS) this.dispatch(kind, { type: 'init' });
    this.interval = this.timers.setInterval(() => this.tick(this.now()), MEDIA_TICK_MS);
  }

  /** Leaves the LiveKit room, stops every track, and stops listening. */
  stop(): void {
    if (this.stopped) return;
    if (this.speaking.size > 0) this.options.bus.emit('media:speaking', { userIds: [] });
    this.stopped = true;
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    if (this.interval !== null) this.timers.clearInterval(this.interval);
    this.interval = null;
    this.adapter.disconnect();
    this.listeners.clear();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): MediaSnapshot => this.snapshot;

  /** The mic or camera toggle (Req 16.1, 16.2, 16.5); the icon changes synchronously. */
  toggle(kind: InputKind): void {
    if (this.stopped) return;
    this.dispatch(kind, { type: 'toggle' });
    // Turning the mic off clears the local indicator now, not on the next tick (Req 17.7).
    if (kind === 'microphone') {
      this.updateSpeakers(this.now());
      this.publish();
    }
  }

  /**
   * Starts a Screen_Share (Req 52.2–52.4): video only, published next to the camera and
   * microphone, whose states it leaves alone. Ignored while a share is starting or running,
   * so one User has at most one. Without `getDisplayMedia`, or when the picker is closed or
   * capture is denied, nothing is published, the share stays idle, and a message says why.
   */
  startScreenShare(): void {
    if (this.stopped || this.share !== 'idle') return;
    if (!this.adapter.screenShareSupported()) {
      this.options.bus.emit('media:notice', { message: SHARE_ERROR_MESSAGES.unsupported });
      return;
    }
    this.share = 'starting';
    this.stopAfterStart = false;
    this.publish();
    this.adapter.startScreenShare().then(
      () => {
        if (this.stopped) return;
        if (this.stopAfterStart) {
          this.share = 'idle';
          void this.adapter.stopScreenShare().catch(() => undefined);
        } else {
          this.share = 'sharing';
        }
        this.publish();
      },
      (error: unknown) => {
        if (this.stopped) return;
        this.share = 'idle';
        this.publish();
        this.options.bus.emit('media:notice', { message: shareErrorMessage(error) });
      },
    );
  }

  /** Ends the local Screen_Share; the snapshot is idle at once (Req 52.10). */
  stopScreenShare(): void {
    if (this.stopped) return;
    if (this.share === 'starting') {
      this.stopAfterStart = true;
      return;
    }
    if (this.share !== 'sharing') return;
    this.share = 'idle';
    this.publish();
    void this.adapter.stopScreenShare().catch(() => undefined);
  }

  /** Switches to another reported device, keeping calls and on/off states (Req 16.3). */
  selectDevice(kind: MediaKind, deviceId: string): void {
    if (this.stopped) return;
    if (!this.devices[kind].some((d) => d.id === deviceId)) return;
    if (this.selected[kind] === deviceId) return;
    this.selected[kind] = deviceId;
    this.publish();
    if (kind === 'speaker') {
      void this.adapter.setSpeaker(deviceId).catch(() => undefined);
      return;
    }
    const state = this.input[kind];
    this.execute(kind, { type: 'apply', seq: state.seq, enabled: state.on });
  }

  /** Advances device recovery, call retries, and volumes to `now`. */
  tick(now: number): void {
    if (this.stopped) return;
    for (const kind of INPUT_KINDS) this.dispatch(kind, { type: 'tick', now });

    const remote = this.adapter.isConnected() ? this.adapter.remotePeers() : new Map();
    const connected = new Set<string>();
    for (const peer of remote.values()) if (peer.connected) connected.add(peer.userId);
    this.connectedPeers = connected;
    // Inside a Private_Area every desired peer is a co-member on the room call (Req 18.10).
    const areaId = this.localAreaId();
    const proximity = areaId === '' ? this.desired : [];
    const step = stepCalls(this.calls, { desired: new Set(proximity), connected, now });
    this.calls = step.table;
    for (const userId of step.retry) this.retryPeer(userId);
    const room = stepRoomCall(this.roomCall, {
      areaId,
      hasMembers: this.desired.length > 0,
      connected: this.desired.some((id) => connected.has(id)),
      now,
    });
    this.roomCall = room.state;
    if (room.retry) this.retryRoomPeers();

    for (const userId of remote.keys()) this.updateVolume(userId, now);
    // Users only: a Screen_Share is not a connected User (Req 32.5, 52.9).
    this.updateVideoQuality(connectedUserCount(remote.values()), now);
    this.updateSpeakers(now);
    this.publish();
  }

  /**
   * Reduces every remote video to REDUCED_VIDEO_MAX at 9 or more connected Users, keeps it
   * at 7–8, and restores the earlier (unlimited) request at 6 or fewer, retrying a failed
   * change on the 1 s, 2 s, 4 s, then 15 s schedule (Req 32.5–32.8). Every tick re-checks
   * the target, so the change starts within one tick and a retry stops once not needed.
   */
  private updateVideoQuality(count: number, now: number): void {
    const step = stepVideoQuality(this.videoQuality, count, now);
    this.videoQuality = step.state;
    const target = step.request;
    if (target === null) return;
    const done = (ok: boolean) => {
      if (this.stopped) return;
      this.videoQuality = videoQualityResult(this.videoQuality, target, ok, this.now());
    };
    this.adapter.setRemoteVideoLimit(target === 'reduced' ? REDUCED_VIDEO_MAX : null).then(
      () => done(true),
      () => done(false),
    );
  }

  /**
   * Samples microphone levels and advances the Active_Speaker classifier to `now`. Only the
   * local User (mic on) and connected desired peers (mic not muted) get a level; everyone
   * else is dropped, which clears their indicator at once (Req 17.7).
   */
  private updateSpeakers(now: number): void {
    const levels = this.adapter.audioLevels();
    const dbfs = new Map<string, number>();
    if (this.input.microphone.on) dbfs.set(this.options.localUserId, linearToDbfs(levels.local));
    if (this.adapter.isConnected()) {
      const remote = this.adapter.remotePeers();
      for (const userId of this.desired) {
        const peer = remote.get(userId);
        const level = levels.remote.get(userId);
        if (peer === undefined || !peer.connected || peer.microphoneMuted || level === undefined) {
          continue;
        }
        dbfs.set(userId, linearToDbfs(level));
      }
    }
    this.speakers = stepSpeakers(this.speakers, dbfs, now);
    const next = activeSpeakers(this.speakers);
    const prev = this.speaking;
    if (next.length === prev.size && next.every((id) => prev.has(id))) return;
    this.speaking = new Set(next);
    this.options.bus.emit('media:speaking', { userIds: next });
  }

  /** The room-call error's Try again button: restarts the Private_Area_Call retries. */
  retryRoomCall(): void {
    if (this.stopped) return;
    const step = retryRoomCall(this.roomCall, this.now());
    this.roomCall = step.state;
    if (step.retry) this.retryRoomPeers();
    this.publish();
  }

  private localAreaId(): string {
    return this.presences.get(this.options.localUserId)?.inPrivateAreaId ?? '';
  }

  /** Retries the room call: every co-member whose call is not connected. */
  private retryRoomPeers(): void {
    for (const userId of this.desired) {
      if (!this.connectedPeers.has(userId)) this.retryPeer(userId);
    }
  }

  /** The volume (0–100) last applied to `userId`'s audio, if any. */
  volumeOf(userId: string): number | undefined {
    return this.appliedVolumes.get(userId);
  }

  private setDesired(peers: readonly string[]): void {
    this.desired = [...new Set(peers)].filter((id) => id !== this.options.localUserId).sort();
    if (this.adapter.isConnected()) this.adapter.setAllowedSubscribers(this.desired);
    this.tick(this.now());
  }

  private rememberPresence(p: {
    userId: string;
    col: number;
    row: number;
    inPrivateAreaId: string;
  }) {
    this.presences.set(p.userId, { col: p.col, row: p.row, inPrivateAreaId: p.inPrivateAreaId });
  }

  /** Center of the Avatar as drawn, else of its authoritative Tile, in Tiles. */
  private centerOf(userId: string): { x: number; y: number } | null {
    const drawn = this.options.positions.get(userId);
    if (drawn !== undefined) return { x: drawn.x + 0.5, y: drawn.y + 0.5 };
    const presence = this.presences.get(userId);
    return presence === undefined ? null : tileCenter(presence);
  }

  private updateVolume(userId: string, now: number): void {
    const local = this.presences.get(this.options.localUserId);
    const remote = this.presences.get(userId);
    const privateCall =
      local !== undefined &&
      remote !== undefined &&
      local.inPrivateAreaId !== '' &&
      local.inPrivateAreaId === remote.inPrivateAreaId;
    const a = this.centerOf(this.options.localUserId);
    const b = this.centerOf(userId);
    const distance = a === null || b === null ? Number.NaN : Math.hypot(a.x - b.x, a.y - b.y);
    const next = nextPeerVolume(this.volumes.get(userId), {
      distance,
      privateCall,
      disconnectRadius: this.disconnectRadius,
      now,
    });
    this.volumes.set(userId, next);
    const applied = this.appliedVolumes.get(userId);
    if (applied !== undefined && Math.abs(applied - next.volume) < 0.01) return;
    this.appliedVolumes.set(userId, next.volume);
    this.adapter.setPeerVolume(userId, next.volume / 100);
  }

  private retryPeer(userId: string): void {
    if (this.adapter.isConnected()) this.adapter.subscribePeer(userId);
    else this.connect();
  }

  private connect(): void {
    if (this.stopped || this.connecting || this.adapter.isConnected()) return;
    const url = this.options.liveKitUrl;
    const token = this.token;
    if (url === null || token === null) {
      // No token yet only matters once a call is due; retries call this then.
      if (url === null || this.desired.length > 0) this.markUnavailable();
      return;
    }
    this.connecting = true;
    this.availability = 'connecting';
    this.publish();
    this.adapter.connect(url, token).then(
      () => {
        this.connecting = false;
        if (this.stopped) return;
        this.availability = 'connected';
        this.adapter.setAllowedSubscribers(this.desired);
        this.tick(this.now());
      },
      () => {
        this.connecting = false;
        if (!this.stopped) this.markUnavailable();
      },
    );
  }

  private onConnection(state: 'connected' | 'reconnecting' | 'disconnected'): void {
    if (state === 'connected') {
      this.availability = 'connected';
      this.adapter.setAllowedSubscribers(this.desired);
    } else if (state === 'reconnecting') {
      this.availability = 'connecting';
    } else if (!this.connecting) {
      this.markUnavailable();
    }
    this.tick(this.now());
  }

  private markUnavailable(): void {
    this.availability = 'unavailable';
    this.publish();
    if (this.unavailableNoticeShown) return;
    this.unavailableNoticeShown = true;
    this.options.bus.emit('media:notice', { message: MEDIA_UNAVAILABLE_MESSAGE });
  }

  private async refreshDevices(): Promise<void> {
    let reported: ReportedDevice[];
    try {
      reported = await this.adapter.listDevices();
    } catch {
      return;
    }
    if (this.stopped) return;
    const lists: Record<MediaKind, MediaDeviceEntry[]> = {
      camera: [],
      microphone: [],
      speaker: [],
    };
    for (const d of reported) {
      lists[d.kind].push({ id: d.id, label: d.label });
      if (d.id !== '') this.labels.set(d.id, d.label);
    }
    this.devices = lists;
    this.publish();
  }

  private dispatch(kind: InputKind, event: InputEvent): void {
    const { state, commands } = inputReducer(this.input[kind], event);
    this.input = { ...this.input, [kind]: state };
    for (const command of commands) this.execute(kind, command);
    this.publish();
  }

  private execute(kind: InputKind, command: InputCommand): void {
    switch (command.type) {
      case 'apply': {
        const deviceId = this.selected[kind];
        this.enqueue(kind, async () => {
          let outcome: 'ok' | 'denied' | 'failed' = 'ok';
          try {
            await this.adapter.applyInput(kind, { deviceId, enabled: command.enabled });
          } catch (error) {
            outcome =
              error instanceof MediaInputError && error.reason === 'denied' ? 'denied' : 'failed';
          }
          this.dispatch(kind, {
            type: 'applied',
            seq: command.seq,
            enabled: command.enabled,
            outcome,
            now: this.now(),
          });
        });
        return;
      }
      case 'attempt': {
        const ids = this.devices[kind].map((d) => d.id);
        const deviceId = recoveryDeviceId(this.selected[kind], ids, command.attempt);
        this.enqueue(kind, async () => {
          let ok = true;
          try {
            await this.adapter.restartInput(kind, deviceId);
          } catch {
            ok = false;
          }
          if (ok && deviceId !== null && this.input[kind].recovery?.inFlight === command.seq) {
            this.selected[kind] = deviceId;
          }
          this.dispatch(kind, { type: 'attempted', seq: command.seq, ok, now: this.now() });
        });
        return;
      }
      case 'notice': {
        const selected = this.selected[kind];
        const label = selected === null ? null : (this.labels.get(selected) ?? null);
        const message =
          command.reason === 'denied'
            ? permissionDeniedMessage(kind)
            : deviceFailedMessage(kind, label);
        this.options.bus.emit('media:notice', { message });
        return;
      }
    }
  }

  private enqueue(kind: InputKind, run: () => Promise<void>): void {
    this.queues[kind] = this.queues[kind].then(async () => {
      if (!this.stopped) await run();
    });
  }

  private buildSnapshot(): MediaSnapshot {
    const remote = this.adapter.isConnected() ? this.adapter.remotePeers() : new Map();
    // Without a LiveKit room every call "fails"; the media notice already says so, so the
    // Portrait_Bar shows no connection-failed card until media is back (Req 57.12, 57.13).
    const failed = new Set(this.availability === 'connected' ? failedPeers(this.calls) : []);
    const peers = this.desired.map((userId): PeerMediaView => {
      const peer = remote.get(userId);
      return {
        userId,
        connected: this.connectedPeers.has(userId),
        failed: failed.has(userId),
        video: peer?.video ?? null,
        microphoneMuted: peer?.microphoneMuted ?? true,
      };
    });
    return {
      availability: this.availability,
      microphone: inputView(this.input.microphone),
      camera: inputView(this.input.camera),
      selected: { ...this.selected },
      devices: this.devices,
      peers,
      speaking: this.speaking,
      roomCallFailed: roomCallFailed(this.roomCall),
      sharing: this.share === 'sharing',
      shareStarting: this.share === 'starting',
      shareSupported: this.adapter.screenShareSupported(),
      screens: this.screensView(),
    };
  }

  /** Remote Screen_Shares of desired peers only, so one goes when its owner's call ends. */
  private screensView(): readonly RemoteScreen[] {
    if (this.remoteScreens.length === 0) return [];
    const desired = new Set(this.desired);
    return this.remoteScreens
      .filter((s) => desired.has(s.userId))
      .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  }

  /** Rebuilds the snapshot and notifies listeners when it changed. */
  private publish(): void {
    const next = this.buildSnapshot();
    const prev = this.snapshot;
    const same =
      next.availability === prev.availability &&
      sameInput(next.microphone, prev.microphone) &&
      sameInput(next.camera, prev.camera) &&
      MEDIA_KINDS.every((k) => next.selected[k] === prev.selected[k]) &&
      next.devices === prev.devices &&
      next.speaking === prev.speaking &&
      next.roomCallFailed === prev.roomCallFailed &&
      next.sharing === prev.sharing &&
      next.shareStarting === prev.shareStarting &&
      next.shareSupported === prev.shareSupported &&
      sameScreens(next.screens, prev.screens) &&
      samePeers(next.peers, prev.peers);
    if (same) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
