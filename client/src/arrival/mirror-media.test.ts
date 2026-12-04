import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { meterLevel, METER_INTERVAL_MS, type MirrorAudio } from './mirror-audio';
import {
  MirrorMedia,
  type MediaDevicesLike,
  type PermissionStatusLike,
  type PermissionsLike,
  type StreamLike,
  type TrackLike,
} from './mirror-media';
import { isOn } from './mirror-state';

/* A hand-written stand-in for the browser's media APIs. */

class FakeTrack implements TrackLike {
  stopped = false;
  private readonly ended = new Set<() => void>();
  constructor(readonly deviceId: string) {}
  stop() {
    this.stopped = true;
  }
  getSettings() {
    return { deviceId: this.deviceId };
  }
  addEventListener(_: 'ended', l: () => void) {
    this.ended.add(l);
  }
  removeEventListener(_: 'ended', l: () => void) {
    this.ended.delete(l);
  }
  end() {
    for (const l of [...this.ended]) l();
  }
}

class FakeStream implements StreamLike {
  constructor(
    readonly kind: 'camera' | 'microphone',
    readonly track: FakeTrack,
  ) {}
  getTracks() {
    return [this.track];
  }
}

interface Info {
  kind: string;
  deviceId: string;
  label: string;
}

class FakeMediaDevices implements MediaDevicesLike<FakeStream> {
  /** Devices reported once access is granted; before that ids and labels are hidden. */
  devices: Info[] = [];
  grantedKinds = new Set<string>();
  /** Answer for each kind's permission prompt. */
  answer: Record<'camera' | 'microphone', 'allow' | 'deny'> = {
    camera: 'allow',
    microphone: 'allow',
  };
  streams: FakeStream[] = [];
  requests: { kind: 'camera' | 'microphone'; deviceId: string | null }[] = [];
  private readonly changes = new Set<() => void>();

  async enumerateDevices() {
    return this.devices.map((d) => {
      const kind = d.kind === 'videoinput' ? 'camera' : 'microphone';
      return d.kind === 'audiooutput' || this.grantedKinds.has(kind)
        ? d
        : { kind: d.kind, deviceId: '', label: '' };
    });
  }

  async getUserMedia(c: {
    video?: boolean | { deviceId: { exact: string } };
    audio?: boolean | { deviceId: { exact: string } };
  }) {
    const kind = c.video !== undefined ? 'camera' : 'microphone';
    const constraint = c.video ?? c.audio;
    const deviceId = typeof constraint === 'object' ? constraint.deviceId.exact : null;
    this.requests.push({ kind, deviceId });
    if (this.answer[kind] === 'deny')
      throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
    const browserKind = kind === 'camera' ? 'videoinput' : 'audioinput';
    const list = this.devices.filter((d) => d.kind === browserKind);
    const device = deviceId === null ? list[0] : list.find((d) => d.deviceId === deviceId);
    if (device === undefined) throw Object.assign(new Error('gone'), { name: 'NotFoundError' });
    this.grantedKinds.add(kind);
    const stream = new FakeStream(kind, new FakeTrack(device.deviceId));
    this.streams.push(stream);
    return stream;
  }

  addEventListener(_: 'devicechange', l: () => void) {
    this.changes.add(l);
  }
  removeEventListener(_: 'devicechange', l: () => void) {
    this.changes.delete(l);
  }
  get listenerCount() {
    return this.changes.size;
  }
  unplug(deviceId: string) {
    this.devices = this.devices.filter((d) => d.deviceId !== deviceId);
    for (const s of this.streams)
      if (s.track.deviceId === deviceId && !s.track.stopped) s.track.end();
    for (const l of [...this.changes]) l();
  }
  live(kind: 'camera' | 'microphone') {
    return this.streams.filter((s) => s.kind === kind && !s.track.stopped);
  }
}

class FakeStatus implements PermissionStatusLike {
  private readonly listeners = new Set<() => void>();
  constructor(public state: string) {}
  addEventListener(_: 'change', l: () => void) {
    this.listeners.add(l);
  }
  removeEventListener(_: 'change', l: () => void) {
    this.listeners.delete(l);
  }
  set(state: string) {
    this.state = state;
    for (const l of [...this.listeners]) l();
  }
}

const devices = (): Info[] => [
  { kind: 'videoinput', deviceId: 'cam-a', label: 'Front Cam' },
  { kind: 'videoinput', deviceId: 'cam-b', label: 'Side Cam' },
  { kind: 'audioinput', deviceId: 'mic-a', label: 'Desk Mic' },
  { kind: 'audiooutput', deviceId: 'default', label: 'Speakers' },
];

function fakeAudio() {
  const meters: { stream: FakeStream; closed: boolean }[] = [];
  const audio: MirrorAudio<FakeStream> & { tones: (string | null)[]; closed: number } = {
    tones: [],
    closed: 0,
    meter(stream) {
      const m = { stream, closed: false };
      meters.push(m);
      return { read: () => 0.5, close: () => (m.closed = true) };
    },
    async playTone(sinkId) {
      audio.tones.push(sinkId);
    },
    close() {
      audio.closed += 1;
    },
  };
  return { audio, meters };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

function setup(opts: { permissions?: PermissionsLike | null; list?: Info[] } = {}) {
  const md = new FakeMediaDevices();
  md.devices = opts.list ?? devices();
  const { audio, meters } = fakeAudio();
  const media = new MirrorMedia<FakeStream>({
    mediaDevices: md,
    permissions: opts.permissions ?? null,
    audio,
  });
  return { md, media, audio, meters };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('MirrorMedia', () => {
  it('prompts when permissions cannot be queried (Firefox), then turns both devices on', async () => {
    const { md, media } = setup({
      permissions: { query: () => Promise.reject(new TypeError('unsupported')) },
    });
    void media.start();
    await flush();
    const s = media.getSnapshot().state;
    expect(s.permission).toEqual({ camera: 'granted', microphone: 'granted' });
    expect(isOn(s, 'camera') && isOn(s, 'microphone')).toBe(true);
    expect(s.selected).toEqual({ camera: 'cam-a', microphone: 'mic-a', speaker: 'default' });
    expect(media.getSnapshot().preview?.track.deviceId).toBe('cam-a');
    // The first access stream is kept: no second camera open for the same device.
    expect(md.requests.filter((r) => r.kind === 'camera')).toHaveLength(1);
  });

  it('meters the microphone at least 10 times per second (Req 4.2)', async () => {
    const { media, meters } = setup();
    void media.start();
    await flush();
    expect(1000 / METER_INTERVAL_MS).toBeGreaterThanOrEqual(10);
    expect(meters).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(METER_INTERVAL_MS);
    expect(media.getLevel()).toBe(0.5);
  });

  it('keeps a denied device off with join still possible (Req 4.7)', async () => {
    const { md, media } = setup();
    md.answer.camera = 'deny';
    void media.start();
    await flush();
    const s = media.getSnapshot().state;
    expect(s.permission.camera).toBe('denied');
    expect(media.getSnapshot().preview).toBeNull();
    expect(media.joinSelection()).toMatchObject({ cameraOn: false, microphoneOn: true });
  });

  it('turns a pending device on when its permission becomes granted (Req 4.6)', async () => {
    const camera = new FakeStatus('prompt');
    const microphone = new FakeStatus('granted');
    const { md, media } = setup({
      permissions: { query: async ({ name }) => (name === 'camera' ? camera : microphone) },
    });
    // The camera prompt stays open until the test answers it.
    const original = md.getUserMedia.bind(md);
    let answer: () => void = () => {};
    md.getUserMedia = (c) =>
      c.video === undefined
        ? original(c)
        : new Promise((resolve) => (answer = () => resolve(original(c))));
    void media.start();
    await flush();
    expect(media.getSnapshot().state.permission.camera).toBe('pending');
    expect(isOn(media.getSnapshot().state, 'camera')).toBe(false);
    expect(media.getSnapshot().preview).toBeNull();

    camera.set('granted');
    answer();
    await flush();
    expect(isOn(media.getSnapshot().state, 'camera')).toBe(true);
    expect(media.getSnapshot().preview?.track.deviceId).toBe('cam-a');
  });

  it('reports no device of a missing type and never asks for it (Req 4.9)', async () => {
    const { md, media } = setup({ list: devices().filter((d) => d.kind !== 'videoinput') });
    void media.start();
    await flush();
    expect(md.requests.map((r) => r.kind)).toEqual(['microphone']);
    expect(media.joinSelection()).toMatchObject({ cameraId: null, cameraOn: false });
  });

  it('switches to another camera on disconnect and keeps it on (Req 4.10)', async () => {
    const { md, media } = setup();
    void media.start();
    await flush();
    md.unplug('cam-a');
    await flush();
    const s = media.getSnapshot().state;
    expect(s.disconnected.camera).toBe('Front Cam');
    expect(s.selected.camera).toBe('cam-b');
    expect(isOn(s, 'camera')).toBe(true);
    expect(media.getSnapshot().preview?.track.deviceId).toBe('cam-b');
  });

  it('sets the microphone off when the last one is disconnected (Req 4.10)', async () => {
    const { md, media, meters } = setup();
    void media.start();
    await flush();
    md.unplug('mic-a');
    await flush();
    const s = media.getSnapshot().state;
    expect(s.selected.microphone).toBeNull();
    expect(isOn(s, 'microphone')).toBe(false);
    expect(meters[0]!.closed).toBe(true);
    expect(media.getLevel()).toBe(0);
  });

  it('switches the preview to a newly selected camera (Req 4.5)', async () => {
    const { md, media } = setup();
    void media.start();
    await flush();
    media.select('camera', 'cam-b');
    await flush();
    expect(md.live('camera').map((s) => s.track.deviceId)).toEqual(['cam-b']);
    media.toggle('camera');
    expect(md.live('camera')).toHaveLength(0);
    expect(media.getSnapshot().preview).toBeNull();
  });

  it('plays the test tone through the selected speaker (Req 4.3)', async () => {
    const { media, audio } = setup();
    void media.start();
    await flush();
    await media.playTestTone();
    expect(audio.tones).toEqual(['default']);
  });

  it('stops every track and closes audio when the screen is left', async () => {
    const { md, media, audio } = setup();
    void media.start();
    await flush();
    const selection = media.joinSelection();
    media.stop();
    expect(md.streams.every((s) => s.track.stopped)).toBe(true);
    expect(md.listenerCount).toBe(0);
    expect(audio.closed).toBe(1);
    expect(selection).toEqual({
      cameraId: 'cam-a',
      microphoneId: 'mic-a',
      speakerId: 'default',
      cameraOn: true,
      microphoneOn: true,
    });
  });

  it('reports no devices when the page has no media access', async () => {
    const media = new MirrorMedia({ mediaDevices: null });
    await media.start();
    expect(media.joinSelection()).toMatchObject({ cameraOn: false, microphoneOn: false });
    expect(media.getSnapshot().state.devicesListed).toBe(true);
  });
});

describe('meterLevel', () => {
  it('reads louder input higher than quieter input (Req 4.2)', () => {
    const tone = (amp: number) => Array.from({ length: 64 }, (_, i) => amp * Math.sin(i));
    expect(meterLevel(new Array(64).fill(0))).toBe(0);
    expect(meterLevel(tone(0.5))).toBeGreaterThan(meterLevel(tone(0.05)));
    expect(meterLevel(tone(0.05))).toBeGreaterThan(meterLevel(tone(0.005)));
    expect(meterLevel(tone(1))).toBeLessThanOrEqual(1);
  });
});
