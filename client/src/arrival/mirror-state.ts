/**
 * The Seance_Mirror device and permission state machine (Req 4.4, 4.6–4.10). Pure: no
 * browser APIs. `MirrorMedia` feeds it device lists and permission answers and acts on the
 * result (starting and stopping tracks); the screen renders it.
 *
 * Rules:
 * - Each device type preselects the browser's default device: the `default` entry when the
 *   browser lists one (Chromium), otherwise the first entry, which is the system default in
 *   every browser's `enumerateDevices` order (Req 4.4).
 * - Camera and microphone are on when their permission is granted and off when it is
 *   denied, pending, or unknown. A permission that becomes granted from pending or unknown
 *   (the answer to the open-time prompt) turns the device on; a later change away from
 *   granted turns it off (Req 4.6, 4.7).
 * - A type with no reported device is off and cannot be turned on (Req 4.9).
 * - If the selected camera or microphone disappears from the list, the mirror names it,
 *   selects the type's default remaining device with the on/off state kept, or sets the
 *   type off if none remains (Req 4.10).
 */

export type MediaKind = 'camera' | 'microphone' | 'speaker';
export type InputKind = 'camera' | 'microphone';
export type MediaPermission = 'granted' | 'denied' | 'pending' | 'unknown';

export const MEDIA_KINDS: readonly MediaKind[] = ['camera', 'microphone', 'speaker'];
export const INPUT_KINDS: readonly InputKind[] = ['camera', 'microphone'];

export interface MediaDeviceEntry {
  /** `deviceId`; `''` for the anonymous entry browsers report before permission. */
  id: string;
  label: string;
}

export interface ReportedDevice extends MediaDeviceEntry {
  kind: MediaKind;
}

/** The devices and states the User joins the World with (Req 4.8); used by task 12.7. */
export interface MediaSelection {
  /** Selected device ids, or null for none (or the browser's default when not listed). */
  cameraId: string | null;
  microphoneId: string | null;
  speakerId: string | null;
  cameraOn: boolean;
  microphoneOn: boolean;
}

export interface MirrorState {
  devices: Record<MediaKind, readonly MediaDeviceEntry[]>;
  /** True once the browser has reported its device list at least once. */
  devicesListed: boolean;
  selected: Record<MediaKind, string | null>;
  permission: Record<InputKind, MediaPermission>;
  /** The User's on/off choice; see `isOn` for whether the device is actually on. */
  on: Record<InputKind, boolean>;
  /** The device was granted but could not be started (in use, unreadable). */
  failed: Record<InputKind, boolean>;
  /** Label of the last selected device that was disconnected, until another is chosen. */
  disconnected: Record<InputKind, string | null>;
  /** Label of the device selected in place of the disconnected one, or null if none. */
  replacement: Record<InputKind, string | null>;
}

export type MirrorEvent =
  | { type: 'devices'; devices: readonly ReportedDevice[] }
  | { type: 'permission'; kind: InputKind; permission: MediaPermission }
  | { type: 'select'; kind: MediaKind; id: string }
  | { type: 'toggle'; kind: InputKind }
  | { type: 'start-failed'; kind: InputKind };

const pair = <T>(value: T): Record<InputKind, T> => ({ camera: value, microphone: value });

export const initialMirrorState: MirrorState = {
  devices: { camera: [], microphone: [], speaker: [] },
  devicesListed: false,
  selected: { camera: null, microphone: null, speaker: null },
  permission: pair<MediaPermission>('unknown'),
  on: pair(false),
  failed: pair(false),
  disconnected: pair<string | null>(null),
  replacement: pair<string | null>(null),
};

export const DEVICE_NOUNS: Readonly<Record<MediaKind, string>> = {
  camera: 'camera',
  microphone: 'microphone',
  speaker: 'speaker',
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const BROWSER_KINDS: Readonly<Record<string, MediaKind>> = {
  videoinput: 'camera',
  audioinput: 'microphone',
  audiooutput: 'speaker',
};

/**
 * Maps `enumerateDevices` output to reported devices: drops unknown kinds and duplicate
 * ids within a kind, and names unlabeled devices ("Camera 1") as browsers hide labels
 * until permission is granted.
 */
export function reportedDevices(
  infos: readonly { kind: string; deviceId: string; label: string }[],
): ReportedDevice[] {
  const out: ReportedDevice[] = [];
  const seen = new Set<string>();
  const counts: Record<MediaKind, number> = { camera: 0, microphone: 0, speaker: 0 };
  for (const info of infos) {
    const kind = BROWSER_KINDS[info.kind];
    if (kind === undefined) continue;
    const key = `${kind}:${info.deviceId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    counts[kind] += 1;
    const label = info.label.trim() || `${capitalize(DEVICE_NOUNS[kind])} ${counts[kind]}`;
    out.push({ kind, id: info.deviceId, label });
  }
  return out;
}

/** The browser's default device in a list: the `default` entry, else the first (Req 4.4). */
export function defaultDeviceId(list: readonly { id: string }[]): string | null {
  if (list.some((d) => d.id === 'default')) return 'default';
  return list[0]?.id ?? null;
}

const labelOf = (list: readonly MediaDeviceEntry[], id: string | null): string | null =>
  id === null ? null : (list.find((d) => d.id === id)?.label ?? null);

/** Whether the camera or microphone is on: chosen on, permitted, and a device is selected. */
export function isOn(state: MirrorState, kind: InputKind): boolean {
  return (
    state.on[kind] &&
    state.permission[kind] === 'granted' &&
    state.selected[kind] !== null &&
    !state.failed[kind]
  );
}

/** Whether the User may switch the device between on and off (Req 4.6). */
export function canToggle(state: MirrorState, kind: InputKind): boolean {
  return state.permission[kind] === 'granted' && state.selected[kind] !== null;
}

function applyDevices(state: MirrorState, devices: readonly ReportedDevice[]): MirrorState {
  const lists: Record<MediaKind, MediaDeviceEntry[]> = { camera: [], microphone: [], speaker: [] };
  for (const d of devices) lists[d.kind].push({ id: d.id, label: d.label });

  const selected = { ...state.selected };
  const on = { ...state.on };
  const disconnected = { ...state.disconnected };
  const replacement = { ...state.replacement };

  for (const kind of MEDIA_KINDS) {
    const list = lists[kind];
    const prev = state.selected[kind];
    if (prev !== null && list.some((d) => d.id === prev)) continue;
    const next = defaultDeviceId(list);
    selected[kind] = next;
    if (kind === 'speaker') continue;
    // A real device that was selected and is now gone was disconnected (Req 4.10). The
    // anonymous pre-permission entry (`''`) is just replaced by the named devices.
    const wasDevice = state.devicesListed && prev !== null && prev !== '';
    if (wasDevice) {
      disconnected[kind] = labelOf(state.devices[kind], prev) ?? capitalize(DEVICE_NOUNS[kind]);
      replacement[kind] = labelOf(list, next);
    }
    if (next === null) on[kind] = false;
  }

  return { ...state, devices: lists, devicesListed: true, selected, on, disconnected, replacement };
}

export function mirrorReducer(state: MirrorState, event: MirrorEvent): MirrorState {
  switch (event.type) {
    case 'devices':
      return applyDevices(state, event.devices);

    case 'permission': {
      const { kind, permission } = event;
      const prev = state.permission[kind];
      if (prev === permission) return state;
      let on = state.on[kind];
      if (permission === 'granted') {
        if (prev === 'pending' || prev === 'unknown') on = true;
      } else {
        on = false;
      }
      return {
        ...state,
        permission: { ...state.permission, [kind]: permission },
        on: { ...state.on, [kind]: on },
        failed: { ...state.failed, [kind]: false },
      };
    }

    case 'select': {
      const { kind, id } = event;
      if (!state.devices[kind].some((d) => d.id === id)) return state;
      const next: MirrorState = { ...state, selected: { ...state.selected, [kind]: id } };
      if (kind === 'speaker') return state.selected.speaker === id ? state : next;
      return {
        ...next,
        failed: { ...state.failed, [kind]: false },
        disconnected: { ...state.disconnected, [kind]: null },
        replacement: { ...state.replacement, [kind]: null },
      };
    }

    case 'toggle': {
      const { kind } = event;
      if (!canToggle(state, kind)) return state;
      const turnOn = !isOn(state, kind);
      return {
        ...state,
        on: { ...state.on, [kind]: turnOn },
        failed: { ...state.failed, [kind]: false },
      };
    }

    case 'start-failed':
      return {
        ...state,
        on: { ...state.on, [event.kind]: false },
        failed: { ...state.failed, [event.kind]: true },
      };
  }
}

/** The devices and on/off states shown at this moment, for joining the World (Req 4.8). */
export function joinSelection(state: MirrorState): MediaSelection {
  const id = (kind: MediaKind) => {
    const value = state.selected[kind];
    return value === null || value === '' ? null : value;
  };
  return {
    cameraId: id('camera'),
    microphoneId: id('microphone'),
    speakerId: id('speaker'),
    cameraOn: isOn(state, 'camera'),
    microphoneOn: isOn(state, 'microphone'),
  };
}

export interface MirrorMessage {
  kind: MediaKind;
  /** `error` for denied, missing, failed, or disconnected devices; `info` otherwise. */
  tone: 'error' | 'info';
  text: string;
}

/**
 * Shown once when the camera or microphone permission is denied (Req 62.6): in-app
 * browsers (inside chat and social apps) often block both.
 */
export const IN_APP_BROWSER_HINT =
  'Opened inside another app? Open this link in Safari or Chrome to use your camera and microphone.';

/** Messages for denied, pending, missing, failed, and disconnected devices (Req 4.7, 4.9, 4.10). */
export function mirrorMessages(state: MirrorState): MirrorMessage[] {
  const out: MirrorMessage[] = [];
  for (const kind of INPUT_KINDS) {
    const noun = DEVICE_NOUNS[kind];
    const lost = state.disconnected[kind];
    if (lost !== null) {
      const instead = state.replacement[kind];
      out.push({
        kind,
        tone: 'error',
        text:
          instead === null
            ? `${capitalize(noun)} "${lost}" was disconnected. No other ${noun} remains, so the ${noun} is off.`
            : `${capitalize(noun)} "${lost}" was disconnected. Switched to "${instead}".`,
      });
    }
    if (state.devicesListed && state.devices[kind].length === 0) {
      if (lost === null) out.push({ kind, tone: 'error', text: `No ${noun} was found.` });
    } else if (state.permission[kind] === 'denied') {
      out.push({
        kind,
        tone: 'error',
        text: `${capitalize(noun)} unavailable: permission was denied. You can still join.`,
      });
    } else if (state.failed[kind]) {
      out.push({ kind, tone: 'error', text: `${capitalize(noun)} could not be started.` });
    } else if (state.permission[kind] === 'pending') {
      out.push({ kind, tone: 'info', text: `Allow ${noun} access in your browser to use it.` });
    }
  }
  if (INPUT_KINDS.some((kind) => state.permission[kind] === 'denied')) {
    out.push({ kind: 'camera', tone: 'info', text: IN_APP_BROWSER_HINT });
  }
  if (state.devicesListed && state.devices.speaker.length === 0) {
    out.push({
      kind: 'speaker',
      tone: 'info',
      text: 'No speaker device was found. The test tone plays through the default output.',
    });
  }
  return out;
}
