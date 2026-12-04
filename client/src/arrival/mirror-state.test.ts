import { describe, expect, it } from 'vitest';
import {
  canToggle,
  IN_APP_BROWSER_HINT,
  defaultDeviceId,
  initialMirrorState,
  isOn,
  joinSelection,
  mirrorMessages,
  mirrorReducer,
  reportedDevices,
  type MirrorEvent,
  type MirrorState,
  type ReportedDevice,
} from './mirror-state';

const run = (events: MirrorEvent[], from: MirrorState = initialMirrorState) =>
  events.reduce(mirrorReducer, from);

const cam = (id: string, label = id): ReportedDevice => ({ kind: 'camera', id, label });
const mic = (id: string, label = id): ReportedDevice => ({ kind: 'microphone', id, label });
const spk = (id: string, label = id): ReportedDevice => ({ kind: 'speaker', id, label });

const allDevices = [cam('cam-a'), cam('cam-b'), mic('default'), mic('mic-a'), spk('default')];
const granted: MirrorEvent[] = [
  { type: 'devices', devices: allDevices },
  { type: 'permission', kind: 'camera', permission: 'granted' },
  { type: 'permission', kind: 'microphone', permission: 'granted' },
];

const texts = (s: MirrorState) => mirrorMessages(s).map((m) => m.text);

describe('reportedDevices', () => {
  it('maps browser kinds, names unlabeled devices, and drops duplicates', () => {
    expect(
      reportedDevices([
        { kind: 'videoinput', deviceId: '', label: '' },
        { kind: 'videoinput', deviceId: '', label: '' },
        { kind: 'audioinput', deviceId: 'default', label: 'Default - USB Mic' },
        { kind: 'audiooutput', deviceId: 'out', label: ' ' },
        { kind: 'other', deviceId: 'x', label: 'x' },
      ]),
    ).toEqual([
      { kind: 'camera', id: '', label: 'Camera 1' },
      { kind: 'microphone', id: 'default', label: 'Default - USB Mic' },
      { kind: 'speaker', id: 'out', label: 'Speaker 1' },
    ]);
  });
});

describe('mirrorReducer', () => {
  it('preselects the default entry, else the first device of each type (Req 4.4)', () => {
    expect(defaultDeviceId([{ id: 'a' }, { id: 'b' }])).toBe('a');
    const s = run([{ type: 'devices', devices: allDevices }]);
    expect(s.selected).toEqual({ camera: 'cam-a', microphone: 'default', speaker: 'default' });
  });

  it('starts camera and microphone off, and turns them on when granted (Req 4.6)', () => {
    const listed = run([{ type: 'devices', devices: allDevices }]);
    expect(isOn(listed, 'camera')).toBe(false);
    expect(isOn(listed, 'microphone')).toBe(false);
    const s = run(granted);
    expect(isOn(s, 'camera')).toBe(true);
    expect(isOn(s, 'microphone')).toBe(true);
  });

  it('turns a pending device on when its permission becomes granted (Req 4.6)', () => {
    const pending = run([
      { type: 'devices', devices: allDevices },
      { type: 'permission', kind: 'camera', permission: 'pending' },
    ]);
    expect(isOn(pending, 'camera')).toBe(false);
    expect(canToggle(pending, 'camera')).toBe(false);
    expect(texts(pending)).toContain('Allow camera access in your browser to use it.');
    const s = mirrorReducer(pending, { type: 'permission', kind: 'camera', permission: 'granted' });
    expect(isOn(s, 'camera')).toBe(true);
  });

  it('keeps a denied device off, names it, and joins with it off (Req 4.7)', () => {
    const s = run([
      { type: 'devices', devices: allDevices },
      { type: 'permission', kind: 'camera', permission: 'denied' },
      { type: 'permission', kind: 'microphone', permission: 'granted' },
      { type: 'toggle', kind: 'camera' },
    ]);
    expect(isOn(s, 'camera')).toBe(false);
    expect(texts(s)).toContain('Camera unavailable: permission was denied. You can still join.');
    expect(joinSelection(s)).toMatchObject({ cameraOn: false, microphoneOn: true });
  });

  it('lets the User switch a granted device off and on', () => {
    const off = run([...granted, { type: 'toggle', kind: 'microphone' }]);
    expect(isOn(off, 'microphone')).toBe(false);
    expect(isOn(mirrorReducer(off, { type: 'toggle', kind: 'microphone' }), 'microphone')).toBe(
      true,
    );
  });

  it('reports missing device types and keeps them off (Req 4.9)', () => {
    const s = run([
      { type: 'devices', devices: [mic('m')] },
      { type: 'permission', kind: 'camera', permission: 'granted' },
      { type: 'permission', kind: 'microphone', permission: 'granted' },
    ]);
    expect(isOn(s, 'camera')).toBe(false);
    expect(canToggle(s, 'camera')).toBe(false);
    expect(texts(s)).toEqual([
      'No camera was found.',
      'No speaker device was found. The test tone plays through the default output.',
    ]);
    expect(joinSelection(s)).toEqual({
      cameraId: null,
      microphoneId: 'm',
      speakerId: null,
      cameraOn: false,
      microphoneOn: true,
    });
  });

  it('replaces a disconnected device and keeps its on/off state (Req 4.10)', () => {
    const on = run(granted);
    const s = mirrorReducer(on, {
      type: 'devices',
      devices: [cam('cam-b', 'Side Cam'), mic('default'), spk('default')],
    });
    expect(s.selected.camera).toBe('cam-b');
    expect(isOn(s, 'camera')).toBe(true);
    expect(texts(s)).toContain('Camera "cam-a" was disconnected. Switched to "Side Cam".');

    const off = run([...granted, { type: 'toggle', kind: 'camera' }]);
    const s2 = mirrorReducer(off, {
      type: 'devices',
      devices: [cam('cam-b'), mic('default'), spk('default')],
    });
    expect(s2.selected.camera).toBe('cam-b');
    expect(isOn(s2, 'camera')).toBe(false);
  });

  it('sets the type off when the last device of that type is disconnected (Req 4.10)', () => {
    const s = mirrorReducer(run(granted), {
      type: 'devices',
      devices: [cam('cam-a'), spk('default')],
    });
    expect(s.selected.microphone).toBeNull();
    expect(isOn(s, 'microphone')).toBe(false);
    expect(texts(s)).toContain(
      'Microphone "default" was disconnected. No other microphone remains, so the microphone is off.',
    );
    // A new microphone plugged in later is selected but stays off until turned on.
    const back = mirrorReducer(s, { type: 'devices', devices: [cam('cam-a'), mic('new')] });
    expect(back.selected.microphone).toBe('new');
    expect(isOn(back, 'microphone')).toBe(false);
  });

  it('swaps the anonymous pre-permission entry for named devices without a disconnect', () => {
    const s = run([
      { type: 'devices', devices: [cam(''), mic('')] },
      { type: 'permission', kind: 'camera', permission: 'granted' },
      { type: 'devices', devices: [cam('cam-a', 'Front'), mic('mic-a')] },
    ]);
    expect(s.selected.camera).toBe('cam-a');
    expect(isOn(s, 'camera')).toBe(true);
    expect(s.disconnected.camera).toBeNull();
  });

  it('selects only listed devices and clears the disconnect message on a choice', () => {
    const lost = mirrorReducer(run(granted), {
      type: 'devices',
      devices: [cam('cam-b'), mic('default')],
    });
    expect(mirrorReducer(lost, { type: 'select', kind: 'camera', id: 'nope' })).toBe(lost);
    const s = mirrorReducer(lost, { type: 'select', kind: 'camera', id: 'cam-b' });
    expect(s.disconnected.camera).toBeNull();
  });

  it('turns a device off when it fails to start', () => {
    const s = mirrorReducer(run(granted), { type: 'start-failed', kind: 'camera' });
    expect(isOn(s, 'camera')).toBe(false);
    expect(texts(s)).toContain('Camera could not be started.');
  });

  it('joins with the selected devices and the states shown (Req 4.8)', () => {
    const s = run([
      ...granted,
      { type: 'select', kind: 'camera', id: 'cam-b' },
      { type: 'select', kind: 'microphone', id: 'mic-a' },
      { type: 'toggle', kind: 'camera' },
    ]);
    expect(joinSelection(s)).toEqual({
      cameraId: 'cam-b',
      microphoneId: 'mic-a',
      speakerId: 'default',
      cameraOn: false,
      microphoneOn: true,
    });
  });
});

describe('in-app browser hint (Req 62.6)', () => {
  it('adds the hint once when the camera or microphone is denied, keeping "You can still join."', () => {
    const one = run([{ type: 'permission', kind: 'camera', permission: 'denied' }]);
    expect(texts(one).filter((t) => t === IN_APP_BROWSER_HINT)).toHaveLength(1);
    expect(texts(one)).toContain('Camera unavailable: permission was denied. You can still join.');
    const both = run([
      { type: 'permission', kind: 'camera', permission: 'denied' },
      { type: 'permission', kind: 'microphone', permission: 'denied' },
    ]);
    expect(texts(both).filter((t) => t === IN_APP_BROWSER_HINT)).toHaveLength(1);
    expect(texts(both).filter((t) => t.endsWith('You can still join.'))).toHaveLength(2);
    expect(IN_APP_BROWSER_HINT).toBe(
      'Opened inside another app? Open this link in Safari or Chrome to use your camera and microphone.',
    );
  });

  it('shows no hint while nothing is denied', () => {
    expect(texts(run([]))).not.toContain(IN_APP_BROWSER_HINT);
  });
});
