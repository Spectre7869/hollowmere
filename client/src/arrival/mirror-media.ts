/**
 * Browser adapter for the Seance_Mirror: drives `mirrorReducer` from
 * `navigator.mediaDevices` (`enumerateDevices`, `getUserMedia`, `devicechange`) and
 * `navigator.permissions`, and keeps the camera preview and microphone meter tracks in step
 * with the state (Req 4.1–4.10).
 *
 * - Permissions: `permissions.query({ name: 'camera' | 'microphone' })` gives the open-time
 *   state and later changes. Firefox does not support these names (the query rejects), so
 *   the state stays unknown until `getUserMedia` answers. Every camera or microphone that is
 *   neither granted nor denied is requested once with `getUserMedia`, which shows the
 *   browser prompt; the request makes the permission pending, and its answer makes it
 *   granted (device on) or denied.
 * - Disconnects: a `devicechange` event or a track's `ended` event re-reads the device list
 *   at once, so the mirror names the lost device and switches well within 2 s (Req 4.10).
 * - Leaving the screen (`stop`): every track is stopped and the AudioContext is closed. No
 *   track is handed to the World; client media (task 12.7) opens its own tracks from the
 *   `MediaSelection` device ids.
 */
import { METER_INTERVAL_MS, type LevelMeter, type MirrorAudio } from './mirror-audio';
import {
  defaultDeviceId,
  initialMirrorState,
  INPUT_KINDS,
  isOn,
  joinSelection,
  mirrorReducer,
  reportedDevices,
  type InputKind,
  type MediaPermission,
  type MediaSelection,
  type MirrorEvent,
  type MirrorState,
} from './mirror-state';

export interface TrackLike {
  stop(): void;
  getSettings?(): { deviceId?: string };
  addEventListener(type: 'ended', listener: () => void): void;
  removeEventListener(type: 'ended', listener: () => void): void;
}

export interface StreamLike {
  getTracks(): TrackLike[];
}

type DeviceConstraint = boolean | { deviceId: { exact: string } };

export interface MediaDevicesLike<S extends StreamLike> {
  enumerateDevices(): Promise<readonly { kind: string; deviceId: string; label: string }[]>;
  getUserMedia(constraints: { video?: DeviceConstraint; audio?: DeviceConstraint }): Promise<S>;
  addEventListener(type: 'devicechange', listener: () => void): void;
  removeEventListener(type: 'devicechange', listener: () => void): void;
}

export interface PermissionStatusLike {
  readonly state: string;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

export interface PermissionsLike {
  query(descriptor: { name: InputKind }): Promise<PermissionStatusLike>;
}

export interface MirrorMediaDeps<S extends StreamLike> {
  /** Null when the page has no media access (insecure context or old browser). */
  mediaDevices: MediaDevicesLike<S> | null;
  permissions?: PermissionsLike | null;
  audio?: MirrorAudio<S> | null;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

export interface MirrorSnapshot<S> {
  state: MirrorState;
  /** The live camera stream for the preview, or null while the camera is off. */
  preview: S | null;
  tonePlaying: boolean;
}

interface Live<S> {
  stream: S;
  /** Device id asked for, or null for "the browser's default". */
  requested: string | null;
  /** Device id the browser actually opened, when it reports one. */
  actual: string | null;
  onEnded: () => void;
}

interface Pending {
  token: number;
  target: string;
  /** Permission requests survive the device being off; device switches do not. */
  access: boolean;
}

const PERMISSION_STATES: Readonly<Record<string, MediaPermission>> = {
  granted: 'granted',
  denied: 'denied',
  prompt: 'pending',
};

const DENIED_ERRORS = new Set(['NotAllowedError', 'SecurityError', 'PermissionDeniedError']);
const MISSING_ERRORS = new Set(['NotFoundError', 'OverconstrainedError', 'NotReadableError']);

const errorName = (e: unknown): string =>
  typeof e === 'object' && e !== null && 'name' in e ? String(e.name) : '';

export class MirrorMedia<S extends StreamLike> {
  private snapshot: MirrorSnapshot<S> = {
    state: initialMirrorState,
    preview: null,
    tonePlaying: false,
  };
  private readonly listeners = new Set<() => void>();
  private level = 0;
  private readonly levelListeners = new Set<() => void>();
  private running = false;
  /** Bumped by start and stop so answers from an earlier run are dropped. */
  private session = 0;
  private initialized = false;
  private readonly live: Record<InputKind, Live<S> | null> = { camera: null, microphone: null };
  private readonly pending: Record<InputKind, Pending | null> = { camera: null, microphone: null };
  private tokens = 0;
  private meter: LevelMeter | null = null;
  private meterTimer: unknown = null;
  private permissionWatches: { status: PermissionStatusLike; listener: () => void }[] = [];
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly deps: MirrorMediaDeps<S>) {
    this.setTimer = deps.setInterval ?? ((fn, ms) => globalThis.setInterval(fn, ms));
    this.clearTimer =
      deps.clearInterval ??
      ((h) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>));
  }

  getSnapshot = (): MirrorSnapshot<S> => this.snapshot;
  get state(): MirrorState {
    return this.snapshot.state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Microphone level 0–1, updated every `METER_INTERVAL_MS` while the microphone is on. */
  getLevel = (): number => this.level;

  subscribeLevel = (listener: () => void): (() => void) => {
    this.levelListeners.add(listener);
    return () => this.levelListeners.delete(listener);
  };

  /** Lists devices, reads permissions, and asks for camera and microphone access. */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const session = ++this.session;
    const md = this.deps.mediaDevices;
    if (md === null) {
      this.dispatch({ type: 'devices', devices: [] });
      return;
    }
    md.addEventListener('devicechange', this.onDeviceChange);
    await Promise.all([this.queryPermissions(session), this.refreshDevices(session)]);
    if (session !== this.session) return;
    this.initialized = true;
    this.requestMissingAccess();
  }

  /** Stops every track, closes the AudioContext, and drops all listeners. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.initialized = false;
    this.session += 1;
    this.deps.mediaDevices?.removeEventListener('devicechange', this.onDeviceChange);
    for (const { status, listener } of this.permissionWatches) {
      status.removeEventListener('change', listener);
    }
    this.permissionWatches = [];
    for (const kind of INPUT_KINDS) {
      this.pending[kind] = null;
      this.stopLive(kind, false);
    }
    this.deps.audio?.close();
    this.snapshot = { ...this.snapshot, preview: null, tonePlaying: false };
    this.emit();
  }

  select(kind: 'camera' | 'microphone' | 'speaker', id: string): void {
    this.dispatch({ type: 'select', kind, id });
  }

  toggle(kind: InputKind): void {
    this.dispatch({ type: 'toggle', kind });
  }

  /** The devices and on/off states shown right now (Req 4.8). */
  joinSelection(): MediaSelection {
    return joinSelection(this.snapshot.state);
  }

  /** Plays the speaker test tone through the selected speaker (Req 4.3). */
  async playTestTone(): Promise<void> {
    const audio = this.deps.audio;
    if (audio == null || this.snapshot.tonePlaying) return;
    const session = this.session;
    this.snapshot = { ...this.snapshot, tonePlaying: true };
    this.emit();
    try {
      await audio.playTone(this.snapshot.state.selected.speaker);
    } finally {
      if (session === this.session) {
        this.snapshot = { ...this.snapshot, tonePlaying: false };
        this.emit();
      }
    }
  }

  private readonly onDeviceChange = () => void this.refreshDevices(this.session);

  private async queryPermissions(session: number): Promise<void> {
    const permissions = this.deps.permissions;
    if (permissions == null) return;
    await Promise.all(
      INPUT_KINDS.map(async (kind) => {
        let status: PermissionStatusLike;
        try {
          status = await permissions.query({ name: kind });
        } catch {
          return; // Firefox: no camera/microphone query; stays unknown.
        }
        if (session !== this.session) return;
        const listener = () => {
          if (session !== this.session) return;
          this.dispatch({
            type: 'permission',
            kind,
            permission: PERMISSION_STATES[status.state] ?? 'unknown',
          });
          this.requestMissingAccess();
        };
        status.addEventListener('change', listener);
        this.permissionWatches.push({ status, listener });
        this.dispatch({
          type: 'permission',
          kind,
          permission: PERMISSION_STATES[status.state] ?? 'unknown',
        });
      }),
    );
  }

  private async refreshDevices(session: number): Promise<void> {
    const md = this.deps.mediaDevices;
    if (md === null) return;
    let infos: readonly { kind: string; deviceId: string; label: string }[];
    try {
      infos = await md.enumerateDevices();
    } catch {
      infos = [];
    }
    if (session !== this.session) return;
    this.dispatch({ type: 'devices', devices: reportedDevices(infos) });
    if (this.initialized) this.requestMissingAccess();
  }

  /** Prompts for each camera or microphone that is present but neither granted nor denied. */
  private requestMissingAccess(): void {
    const state = this.snapshot.state;
    for (const kind of INPUT_KINDS) {
      const permission = state.permission[kind];
      if (permission === 'granted' || permission === 'denied') continue;
      if (state.devices[kind].length === 0 || this.pending[kind] !== null) continue;
      if (permission === 'unknown') {
        this.dispatch({ type: 'permission', kind, permission: 'pending' });
      }
      void this.acquire(kind, null, true);
    }
  }

  private async acquire(kind: InputKind, deviceId: string | null, access: boolean) {
    const md = this.deps.mediaDevices;
    if (md === null) return;
    const session = this.session;
    const token = ++this.tokens;
    this.pending[kind] = { token, target: deviceId ?? '', access };
    const constraint: DeviceConstraint =
      deviceId === null ? true : { deviceId: { exact: deviceId } };
    const current = () => session === this.session && this.pending[kind]?.token === token;
    let stream: S;
    try {
      stream = await md.getUserMedia(
        kind === 'camera' ? { video: constraint } : { audio: constraint },
      );
    } catch (e) {
      if (!current()) return;
      this.pending[kind] = null;
      await this.handleFailure(kind, deviceId, errorName(e), session);
      return;
    }
    if (!current()) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.pending[kind] = null;
    this.stopLive(kind, false);
    this.setLive(kind, stream, deviceId);
    if (this.snapshot.state.permission[kind] !== 'granted') {
      this.dispatch({ type: 'permission', kind, permission: 'granted' });
      // Labels and real ids appear once access is granted.
      void this.refreshDevices(session);
    } else {
      this.sync();
      this.emit();
    }
  }

  private async handleFailure(
    kind: InputKind,
    deviceId: string | null,
    name: string,
    session: number,
  ): Promise<void> {
    if (DENIED_ERRORS.has(name)) {
      this.dispatch({ type: 'permission', kind, permission: 'denied' });
      return;
    }
    if (deviceId !== null && MISSING_ERRORS.has(name)) {
      // The device may have just been unplugged: let the device list decide (Req 4.10).
      await this.refreshDevices(session);
      if (session !== this.session) return;
      if (this.snapshot.state.selected[kind] !== deviceId) return;
    }
    this.dispatch({ type: 'start-failed', kind });
  }

  private setLive(kind: InputKind, stream: S, requested: string | null): void {
    const tracks = stream.getTracks();
    const actual = tracks[0]?.getSettings?.().deviceId ?? null;
    const session = this.session;
    const onEnded = () => {
      if (this.live[kind]?.stream !== stream) return;
      this.stopLive(kind, true);
      void this.refreshDevices(session);
    };
    for (const track of tracks) track.addEventListener('ended', onEnded);
    this.live[kind] = { stream, requested, actual, onEnded };
    if (kind === 'camera') {
      this.snapshot = { ...this.snapshot, preview: stream };
    } else {
      this.startMeter(stream);
    }
  }

  private stopLive(kind: InputKind, notify: boolean): void {
    const live = this.live[kind];
    if (live === null) return;
    this.live[kind] = null;
    for (const track of live.stream.getTracks()) {
      track.removeEventListener('ended', live.onEnded);
      track.stop();
    }
    if (kind === 'camera') {
      this.snapshot = { ...this.snapshot, preview: null };
    } else {
      this.stopMeter();
    }
    if (notify) this.emit();
  }

  private startMeter(stream: S): void {
    this.stopMeter();
    const meter = this.deps.audio?.meter(stream) ?? null;
    if (meter === null) return;
    this.meter = meter;
    this.meterTimer = this.setTimer(() => this.setLevel(meter.read()), METER_INTERVAL_MS);
  }

  private stopMeter(): void {
    if (this.meterTimer !== null) this.clearTimer(this.meterTimer);
    this.meterTimer = null;
    this.meter?.close();
    this.meter = null;
    this.setLevel(0);
  }

  private setLevel(level: number): void {
    if (level === this.level) return;
    this.level = level;
    for (const listener of [...this.levelListeners]) listener();
  }

  /** Whether `live` is the stream for selecting `target` from `list`. */
  private static matches<S>(
    live: Live<S>,
    target: string,
    list: readonly { id: string }[],
  ): boolean {
    if (live.requested === null) return target === '' || target === defaultDeviceId(list);
    return live.requested === target || live.actual === target;
  }

  /** Opens, switches, or stops tracks so they match what the state shows as on. */
  private sync(): void {
    if (!this.running) return;
    const state = this.snapshot.state;
    for (const kind of INPUT_KINDS) {
      const live = this.live[kind];
      const pending = this.pending[kind];
      if (!isOn(state, kind)) {
        this.stopLive(kind, false);
        if (pending !== null && !pending.access) this.pending[kind] = null;
        continue;
      }
      const target = state.selected[kind] ?? '';
      if (live !== null && MirrorMedia.matches(live, target, state.devices[kind])) continue;
      if (pending !== null && (pending.access || pending.target === target)) continue;
      // Close the old device first: some cameras cannot be opened twice.
      this.stopLive(kind, false);
      void this.acquire(kind, target === '' ? null : target, false);
    }
  }

  private dispatch(event: MirrorEvent): void {
    const next = mirrorReducer(this.snapshot.state, event);
    if (next === this.snapshot.state) return;
    this.snapshot = { ...this.snapshot, state: next };
    this.sync();
    this.emit();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** The Seance_Mirror adapter over the page's real media APIs. */
export function createBrowserMirrorMedia(
  audio: MirrorAudio<MediaStream> | null,
): MirrorMedia<MediaStream> {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const permissions = nav?.permissions;
  return new MirrorMedia<MediaStream>({
    mediaDevices: nav?.mediaDevices ?? null,
    permissions:
      permissions === undefined
        ? null
        : { query: (d) => permissions.query({ name: d.name as PermissionName }) },
    audio,
  });
}
