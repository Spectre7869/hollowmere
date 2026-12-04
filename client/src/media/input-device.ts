/**
 * In-World camera and microphone state machine (Req 16.1, 16.2, 16.5–16.8). Pure, with
 * explicit timestamps: it turns User toggles and device results into commands for the
 * media adapter, and the controller feeds the results back in.
 *
 * - Toggle (Req 16.1, 16.2): off → on shows the on icon at once and asks the adapter to
 *   send; on → off stops sending. Results carry the command's `seq`, so the answer to an
 *   older command never overrides a newer toggle.
 * - Permission denied (Req 16.5): the device stays off with the off icon and a message that
 *   permission was denied. Once denied is known, turning the device on keeps the off icon
 *   while the browser is asked again, so the icon never flickers on.
 * - Failure in the World (Req 16.6, 16.8): a device that fails or disconnects is muted or
 *   turned off at once (off icon) and recovery starts: one restart attempt every
 *   `DEVICE_RETRY_INTERVAL_MS`, using that device or another of the same type, for up to
 *   `DEVICE_RECOVERY_MS`. A successful attempt restores the on/off state from before the
 *   failure with no message. When the 5 s end without success, the device is set off,
 *   latched (`latched`), and a message names it. A latched device stays off if it comes
 *   back; only the User's toggle clears the latch and turns it on.
 * - A device that fails to start when the User turns it on enters the same recovery, with
 *   "on" as the state to restore.
 */

/** How long a failed device is retried before it is set off (Req 16.6, 16.8). */
export const DEVICE_RECOVERY_MS = 5000;
/** Time between restart attempts during recovery. */
export const DEVICE_RETRY_INTERVAL_MS = 1000;

export type InputPermission = 'granted' | 'denied' | 'unknown';

export interface InputRecovery {
  startedAt: number;
  /** The on/off state to restore when a restart succeeds. */
  previousOn: boolean;
  /** Restart attempts made so far. */
  attempts: number;
  /** Earliest time of the next attempt. */
  nextAt: number;
  /** `seq` of the attempt in flight, or null. */
  inFlight: number | null;
}

export interface InputState {
  /** Whether the device is sending; the toggle shows the on icon exactly when true. */
  on: boolean;
  /** Set off after a failed recovery; stays off until the User turns it on (Req 16.8). */
  latched: boolean;
  permission: InputPermission;
  recovery: InputRecovery | null;
  /** Id of the latest command; results with another `seq` are stale. */
  seq: number;
}

export type InputEvent =
  | { type: 'init' }
  | { type: 'toggle' }
  | {
      type: 'applied';
      seq: number;
      enabled: boolean;
      outcome: 'ok' | 'denied' | 'failed';
      now: number;
    }
  | { type: 'failed'; now: number }
  | { type: 'attempted'; seq: number; ok: boolean; now: number }
  | { type: 'tick'; now: number }
  | { type: 'permission'; permission: InputPermission };

export type InputCommand =
  | { type: 'apply'; seq: number; enabled: boolean }
  | { type: 'attempt'; seq: number; attempt: number }
  | { type: 'notice'; reason: 'denied' | 'failed' };

export interface InputStep {
  state: InputState;
  commands: InputCommand[];
}

/** The state the World starts with: the Seance_Mirror's on/off choice (Req 4.8, 16.7). */
export function initialInputState(on: boolean): InputState {
  return { on, latched: false, permission: on ? 'granted' : 'unknown', recovery: null, seq: 0 };
}

const apply = (state: InputState, enabled: boolean, patch: Partial<InputState>): InputStep => {
  const seq = state.seq + 1;
  return { state: { ...state, ...patch, seq }, commands: [{ type: 'apply', seq, enabled }] };
};

function giveUp(state: InputState): InputStep {
  const step = apply(state, false, { on: false, latched: true, recovery: null });
  step.commands.push({ type: 'notice', reason: 'failed' });
  return step;
}

function startRecovery(state: InputState, previousOn: boolean, now: number): InputStep {
  return apply(state, false, {
    on: false,
    recovery: { startedAt: now, previousOn, attempts: 0, nextAt: now, inFlight: null },
  });
}

export function inputReducer(state: InputState, event: InputEvent): InputStep {
  const none: InputStep = { state, commands: [] };
  switch (event.type) {
    case 'init':
      return state.on ? apply(state, true, {}) : none;

    case 'toggle':
      if (state.on) return apply(state, false, { on: false });
      // Off, latched, or recovering: the User turns the device on, which ends any recovery.
      return apply(state, true, {
        on: state.permission !== 'denied',
        latched: false,
        recovery: null,
      });

    case 'applied': {
      if (event.seq !== state.seq || !event.enabled) return none;
      if (event.outcome === 'ok') {
        return { state: { ...state, on: true, permission: 'granted' }, commands: [] };
      }
      if (event.outcome === 'denied') {
        return {
          state: { ...state, on: false, permission: 'denied' },
          commands: [{ type: 'notice', reason: 'denied' }],
        };
      }
      // Permitted, but the device would not start: recover, then restore "on".
      return startRecovery(state, true, event.now);
    }

    case 'failed':
      if (state.recovery !== null || state.latched) return none;
      return startRecovery(state, state.on, event.now);

    case 'tick': {
      const recovery = state.recovery;
      if (recovery === null) return none;
      if (event.now - recovery.startedAt >= DEVICE_RECOVERY_MS) return giveUp(state);
      if (recovery.inFlight !== null || event.now < recovery.nextAt) return none;
      const seq = state.seq + 1;
      const attempts = recovery.attempts + 1;
      return {
        state: { ...state, seq, recovery: { ...recovery, attempts, inFlight: seq } },
        commands: [{ type: 'attempt', seq, attempt: attempts }],
      };
    }

    case 'attempted': {
      const recovery = state.recovery;
      if (recovery === null || recovery.inFlight !== event.seq) return none;
      if (event.ok) {
        return apply(state, recovery.previousOn, { on: recovery.previousOn, recovery: null });
      }
      if (event.now - recovery.startedAt >= DEVICE_RECOVERY_MS) return giveUp(state);
      return {
        state: {
          ...state,
          recovery: { ...recovery, inFlight: null, nextAt: event.now + DEVICE_RETRY_INTERVAL_MS },
        },
        commands: [],
      };
    }

    case 'permission': {
      if (event.permission === state.permission) return none;
      const next = { ...state, permission: event.permission };
      if (event.permission === 'denied' && state.on) return apply(next, false, { on: false });
      return { state: next, commands: [] };
    }
  }
}

/**
 * The device a recovery attempt starts (Req 16.6): attempt 1 uses the selected device
 * when it is still reported, and later attempts go round the reported devices of that
 * type, starting after it. With nothing reported, the selected device is tried again
 * (null means the browser's default).
 */
export function recoveryDeviceId(
  selected: string | null,
  reported: readonly string[],
  attempt: number,
): string | null {
  const ids = reported.filter((id) => id !== '');
  if (ids.length === 0) return selected;
  const start = selected === null ? -1 : ids.indexOf(selected);
  const order = start < 0 ? ids : [...ids.slice(start), ...ids.slice(0, start)];
  return order[(Math.max(1, attempt) - 1) % order.length] ?? null;
}
