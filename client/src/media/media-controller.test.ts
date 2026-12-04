import { describe, expect, it } from 'vitest';
import type { InputKind, MediaSelection, ReportedDevice } from '../arrival/mirror-state';
import { createEventBus, type ClientEvents } from '../bus';
import { DrawnPositions } from '../drawn-positions';
import type { PresenceUpdate } from '../net/presence';
import { CONNECT_TIMEOUT_MS, RETRY_GIVE_UP_MS } from './call-retry';
import { DEVICE_RECOVERY_MS } from './input-device';
import {
  MediaInputError,
  type MediaAdapter,
  type MediaAdapterEvent,
  type RemotePeer,
  type RemoteScreen,
  type RemoteVideo,
} from './media-adapter';
import { MEDIA_TICK_MS, MEDIA_UNAVAILABLE_MESSAGE, MediaController } from './media-controller';
import { portraitFrames } from './portrait-frames';
import { SHARE_ERROR_MESSAGES } from './screen-share';

/** In-memory adapter: records calls and lets each test script results and remote state. */
class FakeAdapter implements MediaAdapter {
  connected = false;
  calls: string[] = [];
  connects: Array<{ url: string; token: string }> = [];
  allowed: string[][] = [];
  subscribed: string[] = [];
  volumes = new Map<string, number>();
  peers = new Map<string, RemotePeer>();
  devices: ReportedDevice[] = [
    { kind: 'microphone', id: 'mic-1', label: 'USB Mic' },
    { kind: 'microphone', id: 'mic-2', label: 'Headset' },
    { kind: 'camera', id: 'cam-1', label: 'Webcam' },
    { kind: 'speaker', id: 'spk-1', label: 'Speakers' },
  ];
  speaker: string | null = null;
  /** Result of the next `applyInput` per kind, while set. */
  applyError: Partial<Record<InputKind, MediaInputError>> = {};
  restartWorks = false;
  connectWorks = true;
  private listeners = new Set<(e: MediaAdapterEvent) => void>();

  on(listener: (e: MediaAdapterEvent) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(event: MediaAdapterEvent) {
    for (const l of this.listeners) l(event);
  }
  async connect(url: string, token: string) {
    this.connects.push({ url, token });
    if (!this.connectWorks) throw new Error('unreachable');
    this.connected = true;
  }
  disconnect() {
    this.connected = false;
    this.calls.push('disconnect');
  }
  isConnected() {
    return this.connected;
  }
  async applyInput(kind: InputKind, o: { deviceId: string | null; enabled: boolean }) {
    this.calls.push(`apply ${kind} ${o.deviceId} ${o.enabled ? 'on' : 'off'}`);
    const error = this.applyError[kind];
    if (error && o.enabled) throw error;
  }
  async restartInput(kind: InputKind, deviceId: string | null) {
    this.calls.push(`restart ${kind} ${deviceId}`);
    if (!this.restartWorks) throw new MediaInputError('failed', 'NotReadableError');
  }
  async listDevices() {
    return this.devices;
  }
  async setSpeaker(deviceId: string | null) {
    this.speaker = deviceId;
  }
  setAllowedSubscribers(ids: readonly string[]) {
    this.allowed.push([...ids]);
  }
  remotePeers() {
    return this.peers;
  }
  subscribePeer(userId: string) {
    this.subscribed.push(userId);
  }
  setPeerVolume(userId: string, volume: number) {
    this.volumes.set(userId, volume);
  }
  /** Each `setRemoteVideoLimit` request, in order; `limitFails` makes them reject. */
  limits: Array<{ width: number; height: number } | null> = [];
  limitFails = false;
  async setRemoteVideoLimit(max: { width: number; height: number } | null) {
    this.limits.push(max);
    if (this.limitFails) throw new Error('request failed');
  }
  /** Linear levels the next `audioLevels` reports. */
  localLevel = 0;
  remoteLevels = new Map<string, number>();
  audioLevels() {
    return { local: this.localLevel, remote: this.remoteLevels };
  }
  /** Screen sharing: support, the next start's rejection, and what is published. */
  displayMedia = true;
  shareError: unknown = null;
  screenPublished = false;
  shareStarts = 0;
  private screenListeners = new Set<(s: readonly RemoteScreen[]) => void>();
  screenShareSupported() {
    return this.displayMedia;
  }
  async startScreenShare() {
    this.shareStarts += 1;
    this.calls.push('share start');
    if (this.shareError !== null) throw this.shareError;
    this.screenPublished = true;
  }
  async stopScreenShare() {
    this.calls.push('share stop');
    this.screenPublished = false;
  }
  onRemoteScreens(listener: (s: readonly RemoteScreen[]) => void) {
    this.screenListeners.add(listener);
    listener([]);
    return () => this.screenListeners.delete(listener);
  }
  setScreens(screens: readonly RemoteScreen[]) {
    for (const l of this.screenListeners) l(screens);
  }
  /** The browser's own Stop-sharing control ended the captured track. */
  browserStopsSharing() {
    this.screenPublished = false;
    this.emit({ type: 'screen-ended' });
  }
}

const SELECTION: MediaSelection = {
  cameraId: 'cam-1',
  microphoneId: 'mic-1',
  speakerId: 'spk-1',
  cameraOn: false,
  microphoneOn: true,
};

const presence = (userId: string, col: number, row: number, area = ''): PresenceUpdate => ({
  userId,
  col,
  row,
  direction: 'south',
  status: 'available',
  inPrivateAreaId: area,
  name: userId,
  avatarConfig: '',
  seq: 1,
});

const peer = (userId: string, connected = true): RemotePeer => ({
  userId,
  connected,
  video: null,
  microphoneMuted: false,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setUp(selection: MediaSelection | null = SELECTION, url: string | null = 'ws://lk.test') {
  const bus = createEventBus<ClientEvents>();
  const adapter = new FakeAdapter();
  const positions = new DrawnPositions();
  let now = 0;
  const notices: string[] = [];
  bus.on('media:notice', (e) => notices.push(e.message));
  const controller = new MediaController({
    adapter,
    bus,
    localUserId: 'me',
    selection,
    liveKitUrl: url,
    positions,
    now: () => now,
    timers: { setInterval: () => 1, clearInterval: () => undefined },
  });
  controller.start();
  const at = (t: number) => {
    now = t;
    controller.tick(t);
  };
  return { bus, adapter, positions, controller, notices, at };
}

describe('MediaController inputs', () => {
  it('opens the Seance_Mirror devices with their states and speaker (Req 16.7)', async () => {
    const { adapter, controller } = setUp();
    await flush();
    expect(adapter.calls).toEqual(['apply microphone mic-1 on']);
    expect(adapter.speaker).toBe('spk-1');
    expect(controller.getSnapshot()).toMatchObject({
      microphone: { on: true },
      camera: { on: false },
    });
  });

  it('changes the toggle icon synchronously and stops sending (Req 16.1, 16.2)', async () => {
    const { adapter, controller } = setUp();
    await flush();
    controller.toggle('microphone');
    expect(controller.getSnapshot().microphone.on).toBe(false);
    controller.toggle('camera');
    expect(controller.getSnapshot().camera.on).toBe(true);
    await flush();
    expect(adapter.calls.slice(1)).toEqual(['apply microphone mic-1 off', 'apply camera cam-1 on']);
  });

  it('keeps a denied device off with a permission message (Req 16.5)', async () => {
    const { adapter, controller, notices } = setUp();
    adapter.applyError.camera = new MediaInputError('denied', 'NotAllowedError');
    controller.toggle('camera');
    await flush();
    expect(controller.getSnapshot().camera.on).toBe(false);
    expect(notices).toEqual(['Camera unavailable: permission was denied.']);
  });

  it('switches devices keeping the on/off state, without leaving calls (Req 16.3)', async () => {
    const { adapter, controller } = setUp();
    await flush();
    controller.selectDevice('microphone', 'mic-2');
    controller.selectDevice('speaker', 'spk-1');
    await flush();
    expect(adapter.calls).toEqual(['apply microphone mic-1 on', 'apply microphone mic-2 on']);
    expect(adapter.calls).not.toContain('disconnect');
    expect(controller.getSnapshot()).toMatchObject({
      microphone: { on: true },
      selected: { microphone: 'mic-2' },
    });
  });

  it('mutes a failed device at once, then names it and latches it off after 5 s (Req 16.6, 16.8)', async () => {
    const { adapter, controller, notices, at } = setUp();
    await flush();
    adapter.emit({ type: 'input-ended', kind: 'microphone' });
    expect(controller.getSnapshot().microphone).toEqual({
      on: false,
      latched: false,
      recovering: true,
    });
    for (let t = 0; t <= DEVICE_RECOVERY_MS; t += 100) {
      at(t);
      await flush();
    }
    const restarts = adapter.calls.filter((c) => c.startsWith('restart'));
    expect(restarts.slice(0, 2)).toEqual(['restart microphone mic-1', 'restart microphone mic-2']);
    expect(notices).toEqual([
      'Microphone "USB Mic" stopped working, so the microphone is off. Turn it on again when it is ready.',
    ]);
    expect(controller.getSnapshot().microphone).toEqual({
      on: false,
      latched: true,
      recovering: false,
    });
    // The device comes back: it stays off until the User turns it on.
    adapter.restartWorks = true;
    adapter.emit({ type: 'devices' });
    at(9000);
    await flush();
    expect(controller.getSnapshot().microphone.on).toBe(false);
    controller.toggle('microphone');
    expect(controller.getSnapshot().microphone).toMatchObject({ on: true, latched: false });
  });

  it('restores the previous state with no message when a retry succeeds', async () => {
    const { adapter, controller, notices, at } = setUp();
    await flush();
    adapter.restartWorks = true;
    adapter.emit({ type: 'input-ended', kind: 'microphone' });
    at(0);
    await flush();
    await flush();
    expect(controller.getSnapshot().microphone).toEqual({
      on: true,
      latched: false,
      recovering: false,
    });
    expect(adapter.calls.at(-1)).toBe('apply microphone mic-1 on');
    expect(notices).toEqual([]);
  });
});

describe('MediaController calls', () => {
  it('connects with the token and limits subscribers to the desired peer set', async () => {
    const { bus, adapter } = setUp();
    bus.emit('media:peers', { peers: ['b', 'a', 'me'] });
    bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    expect(adapter.connects).toEqual([{ url: 'ws://lk.test', token: 'jwt' }]);
    expect(adapter.allowed.at(-1)).toEqual(['a', 'b']);
    bus.emit('media:peers', { peers: ['a'] });
    expect(adapter.allowed.at(-1)).toEqual(['a']);
  });

  it('retries an unconnected desired peer 3 times, then flags its frame (Req 13.10)', async () => {
    const { bus, adapter, controller, at } = setUp();
    bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    adapter.peers.set('a', peer('a', false));
    bus.emit('media:peers', { peers: ['a'] });
    for (let t = 0; t <= CONNECT_TIMEOUT_MS + RETRY_GIVE_UP_MS; t += 100) at(t);
    expect(adapter.subscribed).toEqual(['a', 'a', 'a']);
    expect(controller.getSnapshot().peers).toEqual([
      { userId: 'a', connected: false, failed: true, video: null, microphoneMuted: false },
    ]);
    // Connecting later clears the indicator.
    adapter.peers.set('a', peer('a'));
    at(20_000);
    expect(controller.getSnapshot().peers[0]).toMatchObject({ connected: true, failed: false });
  });

  it('stops retrying and shows nothing once the peer is no longer eligible (Req 13.11)', async () => {
    const { bus, adapter, controller, at } = setUp();
    bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    bus.emit('media:peers', { peers: ['a'] });
    at(CONNECT_TIMEOUT_MS);
    expect(adapter.subscribed).toEqual(['a']);
    bus.emit('media:peers', { peers: [] });
    for (let t = CONNECT_TIMEOUT_MS; t <= 20_000; t += 100) at(t);
    expect(adapter.subscribed).toEqual(['a']);
    expect(controller.getSnapshot().peers).toEqual([]);
  });

  it('adds and removes Portrait_Bar frames within 1 s of a call opening or closing (Req 15.5, 15.7, 26.3)', async () => {
    const { bus, adapter, controller, at } = setUp();
    bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    adapter.peers.set('a', peer('a', false));
    adapter.peers.set('b', peer('b', false));
    bus.emit('media:peers', { peers: ['a', 'b'] });
    at(0);
    expect(portraitFrames(controller.getSnapshot().peers)).toEqual([]);
    // Both calls connect; the frames appear on the next tick.
    adapter.peers.set('a', peer('a'));
    adapter.peers.set('b', { ...peer('b'), microphoneMuted: true });
    at(MEDIA_TICK_MS);
    expect(portraitFrames(controller.getSnapshot().peers).map((f) => f.userId)).toEqual(['a', 'b']);
    // 'a' leaves the World: its call closes and its frame goes within one tick.
    adapter.peers.delete('a');
    bus.emit('media:peers', { peers: ['b'] });
    at(2 * MEDIA_TICK_MS);
    expect(portraitFrames(controller.getSnapshot().peers)).toEqual([
      { kind: 'camera', key: 'b', userId: 'b', video: null, microphoneMuted: true, failed: false },
    ]);
    // The last call closes (its track drops): the bar has no frames, so it hides.
    adapter.peers.set('b', peer('b', false));
    at(3 * MEDIA_TICK_MS);
    expect(portraitFrames(controller.getSnapshot().peers)).toEqual([]);
    // Each change showed one tick later, well inside the 1 s limit.
    expect(MEDIA_TICK_MS).toBeLessThanOrEqual(1000);
  });

  it('keeps the World working without LiveKit: one notice, retries in the background', async () => {
    const { bus, adapter, notices, at } = setUp();
    bus.emit('media:peers', { peers: ['a'] });
    at(CONNECT_TIMEOUT_MS);
    expect(notices).toEqual([MEDIA_UNAVAILABLE_MESSAGE]);
    adapter.connectWorks = false;
    bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    for (let t = CONNECT_TIMEOUT_MS; t <= 20_000; t += 1000) {
      at(t);
      await flush();
    }
    expect(adapter.connects.length).toBeGreaterThan(1);
    expect(notices).toEqual([MEDIA_UNAVAILABLE_MESSAGE]);
  });

  it('shows no connection-failed frame while media is unavailable, and again once back (Req 57.12, 57.13)', async () => {
    const { bus, adapter, controller, at } = setUp();
    adapter.connectWorks = false;
    adapter.peers.set('a', peer('a', false));
    bus.emit('media:peers', { peers: ['a'] });
    bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    for (let t = 0; t <= CONNECT_TIMEOUT_MS + RETRY_GIVE_UP_MS; t += 100) {
      at(t);
      await flush();
    }
    expect(controller.getSnapshot().availability).toBe('unavailable');
    expect(controller.getSnapshot().peers[0]).toMatchObject({ connected: false, failed: false });
    expect(portraitFrames(controller.getSnapshot().peers)).toEqual([]);
    // Media comes back while the call to 'a' still fails: the indicator shows again.
    adapter.connectWorks = true;
    bus.emit('media:token', { token: 'jwt-2', room: 'space-1' });
    for (let t = 20_000; t <= 21_000; t += 100) {
      at(t);
      await flush();
    }
    expect(controller.getSnapshot().availability).toBe('connected');
    expect(controller.getSnapshot().peers[0]).toMatchObject({ connected: false, failed: true });
  });

  it('shows the notice when no LiveKit URL is configured', () => {
    const { bus, notices } = setUp(SELECTION, null);
    bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    expect(notices).toEqual([MEDIA_UNAVAILABLE_MESSAGE]);
  });
});

describe('MediaController Private_Area_Call (Req 18.10)', () => {
  async function inRoom() {
    const ctx = setUp();
    ctx.bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    ctx.adapter.peers.set('a', peer('a', false));
    ctx.bus.emit('presence:local', {
      presence: presence('me', 20, 5, 'The Library'),
      spawnedAt: 0,
    });
    ctx.bus.emit('media:peers', { peers: ['a'] });
    return ctx;
  }

  it('retries the room call 3 times 2 s apart, then shows the error, not a frame indicator', async () => {
    const { adapter, controller, at } = await inRoom();
    const times: number[] = [];
    for (let t = 0; t <= 20_000; t += 100) {
      const before = adapter.subscribed.length;
      at(t);
      if (adapter.subscribed.length > before) times.push(t);
    }
    expect(times).toEqual([2000, 4000, 6000]);
    const snapshot = controller.getSnapshot();
    expect(snapshot.roomCallFailed).toBe(true);
    expect(snapshot.peers[0]).toMatchObject({ connected: false, failed: false });
  });

  it('Try again retries at once, and connecting clears the error', async () => {
    const { adapter, controller, at } = await inRoom();
    for (let t = 0; t <= 8000; t += 100) at(t);
    expect(controller.getSnapshot().roomCallFailed).toBe(true);
    controller.retryRoomCall();
    expect(adapter.subscribed).toHaveLength(4);
    expect(controller.getSnapshot().roomCallFailed).toBe(false);
    for (let t = 8100; t <= 20_000; t += 100) at(t);
    expect(controller.getSnapshot().roomCallFailed).toBe(true);
    adapter.peers.set('a', peer('a'));
    at(20_100);
    expect(controller.getSnapshot().roomCallFailed).toBe(false);
    expect(controller.getSnapshot().peers[0]).toMatchObject({ connected: true });
  });

  it('restarts the retries when the User leaves and re-enters', async () => {
    const { bus, adapter, controller, at } = await inRoom();
    for (let t = 0; t <= 8000; t += 100) at(t);
    bus.emit('presence:local', { presence: presence('me', 20, 13), spawnedAt: 0 });
    bus.emit('media:peers', { peers: [] });
    at(9000);
    expect(controller.getSnapshot().roomCallFailed).toBe(false);
    bus.emit('presence:local', { presence: presence('me', 20, 5, 'The Library'), spawnedAt: 0 });
    bus.emit('media:peers', { peers: ['a'] });
    const count = adapter.subscribed.length;
    for (let t = 10_000; t <= 20_000; t += 100) at(t);
    expect(adapter.subscribed.length - count).toBe(3);
    expect(controller.getSnapshot().roomCallFailed).toBe(true);
  });

  it('shows no error while the User is alone in the room', async () => {
    const ctx = setUp();
    ctx.bus.emit('presence:local', {
      presence: presence('me', 20, 5, 'The Library'),
      spawnedAt: 0,
    });
    for (let t = 0; t <= 20_000; t += 500) ctx.at(t);
    expect(ctx.controller.getSnapshot().roomCallFailed).toBe(false);
    expect(ctx.adapter.subscribed).toEqual([]);
  });
});

describe('MediaController volume', () => {
  async function inCall(localArea = '', remoteArea = '') {
    const ctx = setUp();
    ctx.bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    ctx.adapter.peers.set('a', peer('a'));
    ctx.bus.emit('presence:local', { presence: presence('me', 0, 0, localArea), spawnedAt: 0 });
    ctx.bus.emit('presence:remote', {
      presence: presence('a', 3, 0, remoteArea),
      added: true,
      spawnedAt: null,
    });
    ctx.bus.emit('media:peers', { peers: ['a'] });
    return ctx;
  }

  it('applies volumeFor from the drawn positions on the next tick (Req 14.1, 14.6)', async () => {
    const { adapter, positions, at } = await inCall();
    positions.set('me', 0, 0);
    positions.set('a', 2.75, 0);
    at(100);
    expect(adapter.volumes.get('a')).toBeCloseTo(0.5, 6);
    positions.set('a', 0.5, 0);
    at(150);
    expect(adapter.volumes.get('a')).toBe(1);
  });

  it('falls back to the Presence Tile before the Avatar is drawn', async () => {
    const { adapter, at } = await inCall();
    at(100);
    // Tiles 0 and 3 are 3 Tiles apart: 100 × (4.5 − 3) / 3.5.
    expect(adapter.volumes.get('a')).toBeCloseTo(1.5 / 3.5, 6);
  });

  it('fades to silence over 500 ms past Disconnect_Radius (Req 13.2)', async () => {
    const { adapter, positions, at } = await inCall();
    positions.set('me', 0, 0);
    positions.set('a', 1, 0);
    at(0);
    expect(adapter.volumes.get('a')).toBe(1);
    positions.set('a', 9, 0);
    at(50);
    expect(adapter.volumes.get('a')).toBe(1);
    at(300);
    expect(adapter.volumes.get('a')).toBeCloseTo(0.5, 6);
    at(550);
    expect(adapter.volumes.get('a')).toBe(0);
  });

  it('plays Private_Area_Call participants at 100% (Req 14.7)', async () => {
    const { adapter, positions, at } = await inCall('The Library', 'The Library');
    positions.set('me', 0, 0);
    positions.set('a', 4, 0);
    at(100);
    expect(adapter.volumes.get('a')).toBe(1);
  });
});

describe('MediaController active speaker (Req 17)', () => {
  /** −20 dBFS and −60 dBFS as linear amplitude. */
  const LOUD = 0.1;
  const QUIET = 0.001;

  function withEvents(ctx: ReturnType<typeof setUp>) {
    const events: string[][] = [];
    ctx.bus.on('media:speaking', (e) => events.push([...e.userIds]));
    return events;
  }

  /** Ticks every `MEDIA_TICK_MS` from `from` and returns the first time `userId` speaks. */
  function firstSpeaking(ctx: ReturnType<typeof setUp>, userId: string, from: number) {
    for (let t = from; t <= from + 1000; t += MEDIA_TICK_MS) {
      ctx.at(t);
      if (ctx.controller.getSnapshot().speaking.has(userId)) return t;
    }
    return Number.POSITIVE_INFINITY;
  }

  it('shows the local User speaking without a call, within 300 ms (Req 17.2, 17.6)', async () => {
    const ctx = setUp();
    const events = withEvents(ctx);
    await flush();
    ctx.adapter.localLevel = LOUD;
    const at = firstSpeaking(ctx, 'me', 1000);
    expect(at - 1000).toBeGreaterThanOrEqual(100);
    expect(at - 1000).toBeLessThanOrEqual(300);
    expect(events).toEqual([['me']]);
  });

  it('clears the local flame at once when the mic is turned off (Req 17.7)', async () => {
    const ctx = setUp();
    const events = withEvents(ctx);
    await flush();
    ctx.adapter.localLevel = LOUD;
    firstSpeaking(ctx, 'me', 0);
    ctx.controller.toggle('microphone');
    expect(ctx.controller.getSnapshot().speaking.size).toBe(0);
    expect(events).toEqual([['me'], []]);
  });

  async function inCall(peers: string[]) {
    const ctx = setUp();
    ctx.bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    for (const id of peers) ctx.adapter.peers.set(id, peer(id));
    ctx.bus.emit('media:peers', { peers });
    return ctx;
  }

  it('marks a connected peer within 300 ms and clears it 500 ms after it falls silent', async () => {
    const ctx = await inCall(['a']);
    ctx.adapter.remoteLevels.set('a', LOUD);
    const start = 2000;
    const at = firstSpeaking(ctx, 'a', start);
    expect(at - start).toBeLessThanOrEqual(300);
    ctx.adapter.remoteLevels.set('a', QUIET);
    const quietFrom = at + MEDIA_TICK_MS;
    ctx.at(quietFrom);
    ctx.at(quietFrom + 450);
    expect(ctx.controller.getSnapshot().speaking.has('a')).toBe(true);
    ctx.at(quietFrom + 500);
    expect(ctx.controller.getSnapshot().speaking.has('a')).toBe(false);
  });

  it('keeps each speaker independent (Req 17.8)', async () => {
    const ctx = await inCall(['a', 'b']);
    ctx.adapter.remoteLevels.set('a', LOUD);
    ctx.adapter.remoteLevels.set('b', LOUD);
    ctx.adapter.localLevel = LOUD;
    firstSpeaking(ctx, 'b', 0);
    expect([...ctx.controller.getSnapshot().speaking]).toEqual(['a', 'b', 'me']);
    ctx.adapter.remoteLevels.set('a', QUIET);
    for (let t = 200; t <= 1000; t += MEDIA_TICK_MS) ctx.at(t);
    expect([...ctx.controller.getSnapshot().speaking]).toEqual(['b', 'me']);
  });

  it('clears a peer at once when it mutes or leaves the call (Req 17.7)', async () => {
    const ctx = await inCall(['a', 'b']);
    ctx.adapter.remoteLevels.set('a', LOUD);
    ctx.adapter.remoteLevels.set('b', LOUD);
    firstSpeaking(ctx, 'b', 0);
    // 'a' mutes: the adapter reports the change and the glow goes without a 500 ms wait.
    ctx.adapter.peers.set('a', { ...peer('a'), microphoneMuted: true });
    ctx.adapter.emit({ type: 'remote' });
    expect([...ctx.controller.getSnapshot().speaking]).toEqual(['b']);
    // 'b' leaves the call (no longer in the desired peer set).
    ctx.bus.emit('media:peers', { peers: ['a'] });
    expect(ctx.controller.getSnapshot().speaking.size).toBe(0);
  });
});

describe('MediaController remote video quality (Req 32.5–32.8)', () => {
  const LIMIT = { width: 320, height: 180 };

  /** Connects `n` peers; later calls change the count. */
  async function withPeers(ctx: ReturnType<typeof setUp>, n: number) {
    const ids = Array.from({ length: n }, (_, i) => `p${String(i).padStart(2, '0')}`);
    ctx.adapter.peers = new Map(ids.map((id) => [id, peer(id)]));
    ctx.bus.emit('media:peers', { peers: ids });
  }

  /** Ticks every 50 ms from `from` to `to`, letting adapter promises settle each step. */
  async function run(ctx: ReturnType<typeof setUp>, from: number, to: number) {
    for (let t = from; t <= to; t += 50) {
      ctx.at(t);
      await Promise.resolve();
      await Promise.resolve();
    }
  }

  async function connected() {
    const ctx = setUp();
    ctx.bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    return ctx;
  }

  it('reduces every remote video within 2 s at 9 connected Users', async () => {
    const ctx = await connected();
    await withPeers(ctx, 9);
    await run(ctx, 0, 2000);
    expect(ctx.adapter.limits).toEqual([LIMIT]);
  });

  it('does nothing at 8 Users from full, and keeps the reduction at 7 and 8', async () => {
    const ctx = await connected();
    await withPeers(ctx, 8);
    await run(ctx, 0, 500);
    expect(ctx.adapter.limits).toEqual([]);
    await withPeers(ctx, 9);
    await run(ctx, 550, 1000);
    await withPeers(ctx, 8);
    await run(ctx, 1050, 3000);
    await withPeers(ctx, 7);
    await run(ctx, 3050, 6000);
    expect(ctx.adapter.limits).toEqual([LIMIT]);
  });

  it('restores the pre-reduction request within 5 s at 6 Users', async () => {
    const ctx = await connected();
    await withPeers(ctx, 9);
    await run(ctx, 0, 500);
    await withPeers(ctx, 6);
    await run(ctx, 550, 5550);
    expect(ctx.adapter.limits).toEqual([LIMIT, null]);
  });

  it('keeps the resolution and retries after 1 s, 2 s, 4 s, then every 15 s', async () => {
    const ctx = await connected();
    ctx.adapter.limitFails = true;
    await withPeers(ctx, 9);
    await run(ctx, 0, 60_000);
    // Requests at 0, then +1 s, +2 s, +4 s, then every 15 s: 0, 1, 3, 7, 22, 37, 52 s.
    expect(ctx.adapter.limits).toHaveLength(7);
    // The request that finally succeeds ends the retries.
    ctx.adapter.limitFails = false;
    await run(ctx, 60_050, 80_000);
    expect(ctx.adapter.limits).toHaveLength(8);
    await run(ctx, 80_050, 140_000);
    expect(ctx.adapter.limits).toHaveLength(8);
  });

  it('stops retrying when the count no longer calls for the change', async () => {
    const ctx = await connected();
    ctx.adapter.limitFails = true;
    await withPeers(ctx, 9);
    await run(ctx, 0, 500);
    expect(ctx.adapter.limits).toHaveLength(1);
    await withPeers(ctx, 7);
    await run(ctx, 550, 60_000);
    expect(ctx.adapter.limits).toHaveLength(1);
  });

  it('stops a failing restore when the count rises back to 7 or 8', async () => {
    const ctx = await connected();
    await withPeers(ctx, 9);
    await run(ctx, 0, 500);
    ctx.adapter.limitFails = true;
    await withPeers(ctx, 6);
    await run(ctx, 550, 1600);
    expect(ctx.adapter.limits).toEqual([LIMIT, null, null]);
    await withPeers(ctx, 8);
    await run(ctx, 1650, 60_000);
    expect(ctx.adapter.limits).toHaveLength(3);
  });

  it('does not request a restore after a failed reduction when the count drops to 6', async () => {
    const ctx = await connected();
    ctx.adapter.limitFails = true;
    await withPeers(ctx, 9);
    await run(ctx, 0, 500);
    // Still full (the reduce failed); 6 Users want full, so there is nothing to change.
    await withPeers(ctx, 6);
    await run(ctx, 550, 30_000);
    expect(ctx.adapter.limits).toEqual([LIMIT]);
  });
});

describe('MediaController screen share (Req 52.2–52.4, 52.9, 52.10)', () => {
  async function connected() {
    const ctx = setUp();
    ctx.bus.emit('media:token', { token: 'jwt', room: 'space-1' });
    await flush();
    return ctx;
  }

  const video = (): RemoteVideo => ({ attach: (e) => e, detach: (e) => e });

  it('publishes a share and stops it, leaving the camera and microphone as they were', async () => {
    const { adapter, controller } = await connected();
    const before = controller.getSnapshot();
    const applies = adapter.calls.filter((c) => c.startsWith('apply')).length;
    controller.startScreenShare();
    await flush();
    expect(adapter.screenPublished).toBe(true);
    expect(controller.getSnapshot().sharing).toBe(true);
    controller.stopScreenShare();
    expect(controller.getSnapshot().sharing).toBe(false);
    await flush();
    expect(adapter.screenPublished).toBe(false);
    const after = controller.getSnapshot();
    expect(after.microphone).toEqual(before.microphone);
    expect(after.camera).toEqual(before.camera);
    expect(adapter.calls.filter((c) => c.startsWith('apply'))).toHaveLength(applies);
  });

  it.each([
    ['denied', new DOMException('Permission denied by system', 'NotAllowedError')],
    ['cancelled', new DOMException('Permission denied', 'NotAllowedError')],
    ['cancelled', new DOMException('The operation was aborted.', 'AbortError')],
    ['not-found', new DOMException('Requested device not found', 'NotFoundError')],
    ['unsupported', new DOMException('Not supported', 'NotSupportedError')],
    ['failed', new Error('something broke')],
  ] as const)('shows the %s message, publishes nothing, and stays idle', async (kind, error) => {
    const { adapter, controller, notices } = await connected();
    adapter.shareError = error;
    controller.startScreenShare();
    await flush();
    expect(notices).toEqual([SHARE_ERROR_MESSAGES[kind]]);
    expect(adapter.screenPublished).toBe(false);
    expect(controller.getSnapshot().sharing).toBe(false);
    // The control is idle again: the next start goes through.
    adapter.shareError = null;
    controller.startScreenShare();
    await flush();
    expect(adapter.shareStarts).toBe(2);
  });

  it('does not open the picker when the browser has no getDisplayMedia', async () => {
    const { adapter, controller, notices } = await connected();
    adapter.displayMedia = false;
    adapter.emit({ type: 'remote' });
    expect(controller.getSnapshot().shareSupported).toBe(false);
    controller.startScreenShare();
    await flush();
    expect(adapter.shareStarts).toBe(0);
    expect(notices).toEqual([SHARE_ERROR_MESSAGES.unsupported]);
    expect(controller.getSnapshot().sharing).toBe(false);
  });

  it('ignores a second start while starting or sharing (one share per User)', async () => {
    const { adapter, controller } = await connected();
    controller.startScreenShare();
    controller.startScreenShare();
    await flush();
    controller.startScreenShare();
    await flush();
    expect(adapter.shareStarts).toBe(1);
    expect(controller.getSnapshot().sharing).toBe(true);
  });

  it("ends the share at once when the browser's Stop-sharing control ends the track", async () => {
    const { adapter, controller } = await connected();
    controller.startScreenShare();
    await flush();
    const changes: boolean[] = [];
    controller.subscribe(() => changes.push(controller.getSnapshot().sharing));
    adapter.browserStopsSharing();
    // Synchronous with the adapter's event, well inside 500 ms.
    expect(changes).toEqual([false]);
    expect(adapter.calls).not.toContain('share stop');
  });

  it('stops a share that finishes starting after Stop was pressed', async () => {
    const { adapter, controller } = await connected();
    controller.startScreenShare();
    controller.stopScreenShare();
    await flush();
    expect(adapter.calls.slice(-2)).toEqual(['share start', 'share stop']);
    expect(controller.getSnapshot().sharing).toBe(false);
  });

  it('reports remote screens of desired peers by User id and removes them when unpublished', async () => {
    const { bus, adapter, controller } = await connected();
    adapter.peers.set('a', peer('a'));
    adapter.peers.set('b', peer('b'));
    bus.emit('media:peers', { peers: ['a', 'b'] });
    const b = video();
    const a = video();
    adapter.setScreens([
      { userId: 'b', video: b },
      { userId: 'a', video: a },
      { userId: 'stranger', video: video() },
    ]);
    expect(controller.getSnapshot().screens).toEqual([
      { userId: 'a', video: a },
      { userId: 'b', video: b },
    ]);
    // 'a' unpublishes: the adapter reports it and the screen goes at once.
    adapter.setScreens([{ userId: 'b', video: b }]);
    expect(controller.getSnapshot().screens).toEqual([{ userId: 'b', video: b }]);
    // 'b' leaves the call: its screen goes with its camera frame.
    bus.emit('media:peers', { peers: ['a'] });
    expect(controller.getSnapshot().screens).toEqual([]);
  });

  it('does not count screens toward the 9-User video reduction', async () => {
    const ctx = await connected();
    const ids = Array.from({ length: 8 }, (_, i) => `p${i}`);
    ctx.adapter.peers = new Map(ids.map((id) => [id, peer(id)]));
    ctx.bus.emit('media:peers', { peers: ids });
    ctx.adapter.setScreens(ids.map((userId) => ({ userId, video: video() })));
    for (let t = 0; t <= 3000; t += MEDIA_TICK_MS) {
      ctx.at(t);
      await Promise.resolve();
    }
    expect(ctx.controller.getSnapshot().screens).toHaveLength(8);
    expect(ctx.adapter.limits).toEqual([]);
  });
});
