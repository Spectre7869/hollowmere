/**
 * The production `MediaAdapter`, on the official `livekit-client` SDK. Thin by design: the
 * decisions live in `MediaController` and the pure modules it runs.
 *
 * - The room is joined with `autoSubscribe: false`; the Media_Service subscribes this User
 *   to its peers. A call retry only re-requests subscriptions to a peer's tracks, and this
 *   User's own tracks may be subscribed only by the Users in the desired peer set
 *   (`setTrackSubscriptionPermissions(false, …)`), so a modified client cannot listen in.
 * - Local camera and microphone tracks are created here, independent of the room, so the
 *   toggles work before and between connections; they are published while connected.
 *   Turning a device off mutes its track: the microphone stops sending at once and the
 *   camera is released (LiveKit stops a muted camera's capture).
 * - Remote audio plays through `<audio>` elements from `track.attach()`, kept in a hidden
 *   host element; per-peer volume uses `RemoteParticipant.setVolume`. Remote video is only
 *   reported (for the Portrait_Bar, which attaches it to its own `<video>`), never
 *   attached here.
 * - Screen_Share (Req 52): `setScreenShareEnabled` captures video only and publishes a
 *   `ScreenShare` track; its `Ended` event (the browser's Stop-sharing control) or a
 *   `LocalTrackUnpublished` ends the share and is reported as `screen-ended`. Remote
 *   screen tracks are reported through `onRemoteScreens` like camera video, are never
 *   limited by `setRemoteVideoLimit`, and never count toward a peer's connected state.
 * - Microphone levels for the Active_Speaker indicator come from Web Audio meters on the
 *   local track and each subscribed remote microphone track (`audio-meters.ts`), not from
 *   LiveKit's SFU-reported `audioLevel`.
 */
import {
  ConnectionState,
  createLocalAudioTrack,
  createLocalVideoTrack,
  LocalAudioTrack,
  LocalVideoTrack,
  MediaDeviceFailure,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  TrackEvent,
  VideoQuality,
  type LocalTrack,
  type LocalTrackPublication,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { reportedDevices, type InputKind, type ReportedDevice } from '../arrival/mirror-state';
import { AudioMeters } from './audio-meters';
import {
  MediaInputError,
  type AudioLevels,
  type MediaAdapter,
  type MediaAdapterEvent,
  type RemotePeer,
  type RemoteScreen,
} from './media-adapter';
import { displayMediaSupported } from './screen-share';
import { videoLimitApplies, type RemoteVideoSource } from './video-quality';

const SOURCES: Readonly<Record<InputKind, Track.Source>> = {
  camera: Track.Source.Camera,
  microphone: Track.Source.Microphone,
};

/** Signal and peer-connection timeouts, so a failed connect returns well inside a retry. */
const WEBSOCKET_TIMEOUT_MS = 2500;
const PEER_CONNECTION_TIMEOUT_MS = 4000;

type LocalInputTrack = LocalAudioTrack | LocalVideoTrack;

/** Meter key of the local microphone; remote meters use `remote:{identity}`. */
const LOCAL_METER = 'local';

function toInputError(error: unknown): MediaInputError {
  if (error instanceof MediaInputError) return error;
  const failure = MediaDeviceFailure.getFailure(error);
  const message = error instanceof Error ? error.message : 'device failed';
  return new MediaInputError(
    failure === MediaDeviceFailure.PermissionDenied ? 'denied' : 'failed',
    message,
  );
}

/** Which remote video a publication carries, or null for audio. */
function videoSource(publication: RemoteTrackPublication): RemoteVideoSource | null {
  if (publication.source === Track.Source.Camera) return 'camera';
  if (publication.source === Track.Source.ScreenShare) return 'screen';
  return null;
}

const sameScreens = (a: readonly RemoteScreen[], b: readonly RemoteScreen[]) =>
  a.length === b.length && a.every((s, i) => s.userId === b[i]?.userId && s.video === b[i]?.video);

const sinkSupported = (): boolean =>
  typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

export class LiveKitMediaAdapter implements MediaAdapter {
  private room: Room | null = null;
  private readonly listeners = new Set<(event: MediaAdapterEvent) => void>();
  private readonly tracks: Partial<Record<InputKind, LocalInputTrack>> = {};
  private readonly volumes = new Map<string, number>();
  private allowed: readonly string[] = [];
  /** The cap on remote video size, applied to every camera track as it is subscribed. */
  private videoLimit: { width: number; height: number } | null = null;
  private speakerId: string | null = null;
  private readonly detach: Array<() => void> = [];
  private readonly meters = new AudioMeters();
  /** The published local screen-share track while sharing. */
  private screenTrack: LocalTrack | null = null;
  private screenStarting: Promise<void> | null = null;
  private readonly screenListeners = new Set<(screens: readonly RemoteScreen[]) => void>();
  private screens: readonly RemoteScreen[] = [];

  constructor(private readonly audioHost: HTMLElement) {
    const devices = navigator.mediaDevices;
    if (devices?.addEventListener) {
      const onChange = () => this.emit({ type: 'devices' });
      devices.addEventListener('devicechange', onChange);
      this.detach.push(() => devices.removeEventListener('devicechange', onChange));
    }
    for (const kind of ['camera', 'microphone'] as const) void this.watchPermission(kind);
  }

  on(listener: (event: MediaAdapterEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isConnected(): boolean {
    return this.room?.state === ConnectionState.Connected;
  }

  async connect(url: string, token: string): Promise<void> {
    this.closeRoom();
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioOutput: this.speakerId === null ? undefined : { deviceId: this.speakerId },
    });
    this.room = room;
    this.bindRoom(room);
    try {
      await room.connect(url, token, {
        autoSubscribe: false,
        maxRetries: 0,
        websocketTimeout: WEBSOCKET_TIMEOUT_MS,
        peerConnectionTimeout: PEER_CONNECTION_TIMEOUT_MS,
      });
    } catch (error) {
      if (this.room === room) this.closeRoom();
      throw error;
    }
    if (this.room !== room) return;
    this.applyPermissions();
    for (const kind of ['camera', 'microphone'] as const) {
      const track = this.tracks[kind];
      if (track !== undefined && !track.isMuted) await this.publish(track);
    }
    // The User clicked Join, so playback is normally allowed; if not, the next click is.
    if (!room.canPlaybackAudio) this.resumeAudioOnClick(room);
  }

  disconnect(): void {
    this.closeRoom();
    for (const kind of ['camera', 'microphone'] as const) {
      this.tracks[kind]?.stop();
      delete this.tracks[kind];
    }
    for (const undo of this.detach.splice(0)) undo();
    this.meters.close();
    this.listeners.clear();
    this.screenListeners.clear();
  }

  screenShareSupported(): boolean {
    return typeof navigator !== 'undefined' && displayMediaSupported(navigator.mediaDevices);
  }

  /**
   * `setScreenShareEnabled` calls `getDisplayMedia` with `audio: false`, so no tab or system
   * audio is captured, and publishes a `ScreenShare` track next to the camera and
   * microphone tracks, which it does not touch (Req 52.2). Frames are encoded at up to
   * 15 fps (1080p). A second call while sharing or starting does nothing new.
   */
  startScreenShare(): Promise<void> {
    if (this.screenTrack !== null) return Promise.resolve();
    if (this.screenStarting !== null) return this.screenStarting;
    const starting = this.publishScreen().finally(() => {
      if (this.screenStarting === starting) this.screenStarting = null;
    });
    this.screenStarting = starting;
    return starting;
  }

  private async publishScreen(): Promise<void> {
    const room = this.room;
    if (room === null || !this.isConnected()) {
      throw new Error('Not connected to the media room.');
    }
    const publication = await room.localParticipant.setScreenShareEnabled(
      true,
      { audio: false, contentHint: 'detail' },
      { screenShareEncoding: ScreenSharePresets.h1080fps15.encoding },
    );
    const track = publication?.track;
    if (track === undefined) throw new Error('The screen could not be published.');
    if (this.room !== room) {
      // The room closed while the picker was open: drop the capture.
      track.stop();
      throw new Error('The media room closed.');
    }
    this.screenTrack = track;
    // The browser's Stop-sharing control ends the captured track. LiveKit unpublishes a
    // screen track on `Ended` too; reporting it here ends the share at once (Req 52.10).
    track.once(TrackEvent.Ended, () => this.screenEnded(track));
  }

  async stopScreenShare(): Promise<void> {
    const track = this.screenTrack;
    this.screenTrack = null;
    const room = this.room;
    if (room !== null && this.isConnected()) {
      await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
    }
    track?.stop();
  }

  onRemoteScreens(listener: (screens: readonly RemoteScreen[]) => void): () => void {
    this.screenListeners.add(listener);
    listener(this.screens);
    return () => this.screenListeners.delete(listener);
  }

  /** The local share ended without `stopScreenShare`; `track` is the one that ended. */
  private screenEnded(track: LocalTrack): void {
    if (this.screenTrack !== track) return;
    this.screenTrack = null;
    const room = this.room;
    if (room !== null && this.isConnected()) {
      const published = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
      if (published?.track === track) {
        void room.localParticipant.unpublishTrack(track, true).catch(() => undefined);
      }
    }
    track.stop();
    this.emit({ type: 'screen-ended' });
  }

  /** Subscribed, unmuted remote Screen_Shares, one per User, in participant order. */
  private remoteScreens(): RemoteScreen[] {
    const out: RemoteScreen[] = [];
    const room = this.room;
    if (room === null) return out;
    for (const participant of room.remoteParticipants.values()) {
      const pub = participant.getTrackPublication(Track.Source.ScreenShare);
      if (pub?.isSubscribed && !pub.isMuted && pub.videoTrack) {
        out.push({ userId: participant.identity, video: pub.videoTrack });
      }
    }
    return out;
  }

  /** Reports the remote Screen_Shares to listeners when they changed. */
  private updateScreens(): void {
    const next = this.remoteScreens();
    if (sameScreens(next, this.screens)) return;
    this.screens = next;
    for (const listener of [...this.screenListeners]) listener(next);
  }

  async applyInput(
    kind: InputKind,
    { deviceId, enabled }: { deviceId: string | null; enabled: boolean },
  ): Promise<void> {
    const track = this.tracks[kind];
    try {
      if (track === undefined) {
        if (!enabled) return;
        const created = await this.createTrack(kind, deviceId);
        await this.publish(created);
        return;
      }
      if (!enabled) {
        await track.mute();
        if (deviceId !== null) await track.setDeviceId(deviceId);
        return;
      }
      if (deviceId !== null) await track.setDeviceId(deviceId);
      await track.unmute();
      await this.publish(track);
    } catch (error) {
      throw toInputError(error);
    }
  }

  async restartInput(kind: InputKind, deviceId: string | null): Promise<void> {
    const old = this.tracks[kind];
    delete this.tracks[kind];
    if (old !== undefined) {
      old.off(TrackEvent.Ended, this.endedHandler(kind));
      const room = this.room;
      if (room !== null && this.isConnected()) {
        await room.localParticipant.unpublishTrack(old, true).catch(() => undefined);
      }
      old.stop();
    }
    try {
      const track = await this.createTrack(kind, deviceId);
      await track.mute();
    } catch (error) {
      throw toInputError(error);
    }
  }

  async listDevices(): Promise<ReportedDevice[]> {
    const devices = navigator.mediaDevices;
    if (!devices?.enumerateDevices) return [];
    return reportedDevices(await devices.enumerateDevices());
  }

  async setSpeaker(deviceId: string | null): Promise<void> {
    this.speakerId = deviceId;
    if (deviceId === null || !sinkSupported()) return;
    await this.room?.switchActiveDevice('audiooutput', deviceId);
  }

  setAllowedSubscribers(userIds: readonly string[]): void {
    this.allowed = [...userIds];
    this.applyPermissions();
  }

  remotePeers(): ReadonlyMap<string, RemotePeer> {
    const out = new Map<string, RemotePeer>();
    const room = this.room;
    if (room === null) return out;
    for (const participant of room.remoteParticipants.values()) {
      // A Screen_Share never decides whether the call is connected (Req 52.9).
      const pubs = [...participant.trackPublications.values()].filter(
        (p) => p.source === Track.Source.Camera || p.source === Track.Source.Microphone,
      );
      const camera = participant.getTrackPublication(Track.Source.Camera);
      const mic = participant.getTrackPublication(Track.Source.Microphone);
      out.set(participant.identity, {
        userId: participant.identity,
        connected: pubs.every((p) => p.isSubscribed),
        // A muted camera reports no video, so its frame shows the Avatar portrait (Req 15.2).
        video:
          camera?.isSubscribed && !camera.isMuted && camera.videoTrack ? camera.videoTrack : null,
        microphoneMuted: mic === undefined || mic.isMuted,
      });
    }
    return out;
  }

  subscribePeer(userId: string): void {
    const participant = this.findParticipant(userId);
    if (participant === undefined) return;
    for (const pub of participant.trackPublications.values()) {
      if (!pub.isSubscribed) pub.setSubscribed(true);
    }
  }

  setPeerVolume(userId: string, volume: number): void {
    const v = Math.min(1, Math.max(0, volume));
    this.volumes.set(userId, v);
    this.findParticipant(userId)?.setVolume(v, Track.Source.Microphone);
  }

  async setRemoteVideoLimit(max: { width: number; height: number } | null): Promise<void> {
    this.videoLimit = max;
    const room = this.room;
    // No connected room means nothing could be requested: report it so the controller
    // keeps the current resolution and retries (Req 32.7).
    if (room === null || room.state !== ConnectionState.Connected) {
      throw new Error('Not connected to the media room.');
    }
    let failure: unknown = null;
    for (const participant of room.remoteParticipants.values()) {
      for (const pub of participant.trackPublications.values()) {
        const source = videoSource(pub);
        if (source === null || !videoLimitApplies(source)) continue;
        try {
          this.applyVideoLimit(pub);
        } catch (error) {
          failure = error;
        }
      }
    }
    if (failure !== null) throw failure instanceof Error ? failure : new Error(String(failure));
  }

  /**
   * Adaptive stream stays on and requests the smaller of its own size and this limit, so
   * the cap holds. Clearing the limit asks for the highest quality, which removes the
   * dimension request (nothing else in the app sets one) and leaves adaptive stream alone.
   */
  private applyVideoLimit(publication: RemoteTrackPublication): void {
    if (this.videoLimit === null) publication.setVideoQuality(VideoQuality.HIGH);
    else publication.setVideoDimensions(this.videoLimit);
  }

  audioLevels(): AudioLevels {
    const mic = this.tracks.microphone;
    // A muted local track sends silence; report 0 at once rather than metering it.
    const local = this.meters.level(
      LOCAL_METER,
      mic === undefined || mic.isMuted ? undefined : mic.mediaStreamTrack,
    );
    const remote = new Map<string, number>();
    const keep = new Set([LOCAL_METER]);
    const room = this.room;
    if (room !== null) {
      for (const participant of room.remoteParticipants.values()) {
        const pub = participant.getTrackPublication(Track.Source.Microphone);
        const track = pub?.isSubscribed && !pub.isMuted ? pub.track : undefined;
        if (track === undefined) continue;
        const key = `remote:${participant.identity}`;
        keep.add(key);
        remote.set(participant.identity, this.meters.level(key, track.mediaStreamTrack));
      }
    }
    this.meters.retain(keep);
    return { local, remote };
  }

  private findParticipant(userId: string): RemoteParticipant | undefined {
    const room = this.room;
    if (room === null) return undefined;
    for (const participant of room.remoteParticipants.values()) {
      if (participant.identity === userId) return participant;
    }
    return undefined;
  }

  private readonly endedHandlers = new Map<InputKind, () => void>();

  private endedHandler(kind: InputKind): () => void {
    let handler = this.endedHandlers.get(kind);
    if (handler === undefined) {
      handler = () => {
        // A backgrounded mobile tab loses its tracks; LiveKit reacquires them on return.
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        this.emit({ type: 'input-ended', kind });
      };
      this.endedHandlers.set(kind, handler);
    }
    return handler;
  }

  private async createTrack(kind: InputKind, deviceId: string | null): Promise<LocalInputTrack> {
    const options = deviceId === null ? {} : { deviceId };
    const track =
      kind === 'camera'
        ? await createLocalVideoTrack(options)
        : await createLocalAudioTrack(options);
    track.on(TrackEvent.Ended, this.endedHandler(kind));
    this.tracks[kind] = track;
    return track;
  }

  private async publish(track: LocalInputTrack): Promise<void> {
    const room = this.room;
    if (room === null || !this.isConnected()) return;
    const source = track instanceof LocalVideoTrack ? SOURCES.camera : SOURCES.microphone;
    const published = room.localParticipant.getTrackPublication(source);
    if (published?.track === track) return;
    if (published?.track !== undefined) {
      await room.localParticipant.unpublishTrack(published.track, false).catch(() => undefined);
    }
    await room.localParticipant.publishTrack(track, { source });
  }

  private applyPermissions(): void {
    const room = this.room;
    if (room === null || !this.isConnected()) return;
    // `allowAll` per allowed User covers every track this User publishes, the screen-share
    // track included, so only the desired peer set can subscribe to a Screen_Share.
    room.localParticipant.setTrackSubscriptionPermissions(
      false,
      this.allowed.map((id) => ({ participantIdentity: id, allowAll: true })),
    );
  }

  private bindRoom(room: Room): void {
    const remote = () => {
      if (this.room !== room) return;
      this.updateScreens();
      this.emit({ type: 'remote' });
    };
    room
      .on(RoomEvent.Connected, () => this.emitConnection(room, 'connected'))
      .on(RoomEvent.Reconnected, () => {
        this.applyPermissions();
        this.emitConnection(room, 'connected');
      })
      .on(RoomEvent.Reconnecting, () => this.emitConnection(room, 'reconnecting'))
      .on(RoomEvent.Disconnected, () => this.emitConnection(room, 'disconnected'))
      .on(RoomEvent.ParticipantConnected, remote)
      .on(RoomEvent.ParticipantDisconnected, remote)
      .on(RoomEvent.TrackPublished, remote)
      .on(RoomEvent.TrackUnpublished, remote)
      .on(RoomEvent.TrackMuted, remote)
      .on(RoomEvent.TrackUnmuted, remote)
      .on(RoomEvent.TrackSubscriptionStatusChanged, remote)
      .on(RoomEvent.TrackSubscriptionFailed, remote)
      .on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
        const track = pub.track;
        if (pub.source === Track.Source.ScreenShare && track !== undefined) {
          this.screenEnded(track);
        }
      })
      .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub, participant: RemoteParticipant) => {
        const source = videoSource(pub);
        if (source === 'screen') {
          // A Screen_Share is always requested at its published resolution (Req 52.9).
          pub.setVideoQuality(VideoQuality.HIGH);
        } else if (source !== null && videoLimitApplies(source) && this.videoLimit !== null) {
          this.applyVideoLimit(pub);
        }
        if (track.kind === Track.Kind.Audio) {
          const element = track.attach();
          this.audioHost.appendChild(element);
          const volume = this.volumes.get(participant.identity);
          if (volume !== undefined) participant.setVolume(volume, Track.Source.Microphone);
        }
        remote();
      })
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        this.detachTrack(track);
        remote();
      });
  }

  /**
   * Detaches every element from `track`, removing only the adapter's own audio elements;
   * Portrait_Bar `<video>` elements belong to React and stay in the document.
   */
  private detachTrack(track: RemoteTrack): void {
    for (const element of track.detach()) {
      if (this.audioHost.contains(element)) element.remove();
    }
  }

  private emitConnection(room: Room, state: 'connected' | 'reconnecting' | 'disconnected'): void {
    if (this.room === room) this.emit({ type: 'connection', state });
  }

  private resumeAudioOnClick(room: Room): void {
    const resume = () => {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
      if (this.room === room) void room.startAudio().catch(() => undefined);
    };
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
    this.detach.push(() => {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
    });
  }

  private closeRoom(): void {
    const room = this.room;
    this.room = null;
    if (room === null) return;
    room.removeAllListeners();
    for (const participant of room.remoteParticipants.values()) {
      for (const pub of participant.trackPublications.values()) {
        if (pub.track !== undefined) this.detachTrack(pub.track);
      }
    }
    // Camera and microphone tracks belong to the adapter and survive a reconnect. A screen
    // capture belongs to the room it was published in, so it ends with it.
    const screen = this.screenTrack;
    this.screenTrack = null;
    void room.disconnect(false);
    if (screen !== null) {
      screen.stop();
      this.emit({ type: 'screen-ended' });
    }
    this.updateScreens();
  }

  private async watchPermission(kind: InputKind): Promise<void> {
    const permissions = navigator.permissions;
    if (permissions?.query === undefined) return;
    let status: PermissionStatus;
    try {
      status = await permissions.query({ name: kind as PermissionName });
    } catch {
      return; // Firefox does not support camera/microphone permission queries.
    }
    const report = () => {
      const permission =
        status.state === 'granted' ? 'granted' : status.state === 'denied' ? 'denied' : 'unknown';
      this.emit({ type: 'permission', kind, permission });
    };
    status.addEventListener('change', report);
    this.detach.push(() => status.removeEventListener('change', report));
    report();
  }

  private emit(event: MediaAdapterEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
