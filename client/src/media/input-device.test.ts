import { describe, expect, it } from 'vitest';
import {
  DEVICE_RECOVERY_MS,
  DEVICE_RETRY_INTERVAL_MS,
  initialInputState,
  inputReducer,
  recoveryDeviceId,
  type InputCommand,
  type InputEvent,
  type InputState,
} from './input-device';

/** Applies events in order, collecting every command. */
function play(state: InputState, ...events: InputEvent[]) {
  const commands: InputCommand[] = [];
  for (const event of events) {
    const step = inputReducer(state, event);
    state = step.state;
    commands.push(...step.commands);
  }
  return { state, commands };
}

const lastSeq = (s: InputState) => s.seq;

describe('inputReducer toggles', () => {
  it('opens the device at start when the Seance_Mirror had it on (Req 16.7)', () => {
    expect(play(initialInputState(true), { type: 'init' }).commands).toEqual([
      { type: 'apply', seq: 1, enabled: true },
    ]);
    expect(play(initialInputState(false), { type: 'init' }).commands).toEqual([]);
  });

  it('switches the icon at once on toggle and asks the adapter (Req 16.1, 16.2)', () => {
    const off = play(initialInputState(true), { type: 'toggle' });
    expect(off.state.on).toBe(false);
    expect(off.commands).toEqual([{ type: 'apply', seq: 1, enabled: false }]);
    const on = play(off.state, { type: 'toggle' });
    expect(on.state.on).toBe(true);
    expect(on.commands).toEqual([{ type: 'apply', seq: 2, enabled: true }]);
  });

  it('keeps the device off with a permission message when permission is denied (Req 16.5)', () => {
    const toggled = play(initialInputState(false), { type: 'toggle' });
    const denied = play(toggled.state, {
      type: 'applied',
      seq: lastSeq(toggled.state),
      enabled: true,
      outcome: 'denied',
      now: 0,
    });
    expect(denied.state.on).toBe(false);
    expect(denied.state.permission).toBe('denied');
    expect(denied.commands).toEqual([{ type: 'notice', reason: 'denied' }]);
    // Once denied is known, a new toggle keeps the off icon while asking again.
    const again = play(denied.state, { type: 'toggle' });
    expect(again.state.on).toBe(false);
    expect(again.commands).toEqual([{ type: 'apply', seq: 2, enabled: true }]);
  });

  it('ignores the answer to an older command', () => {
    const on = play(initialInputState(false), { type: 'toggle' }, { type: 'toggle' });
    const stale = play(on.state, {
      type: 'applied',
      seq: 1,
      enabled: true,
      outcome: 'denied',
      now: 0,
    });
    expect(stale.state).toBe(on.state);
    expect(stale.commands).toEqual([]);
  });
});

describe('inputReducer device failure in the World (Req 16.6, 16.8)', () => {
  const failAt = (state: InputState, now: number) => play(state, { type: 'failed', now });

  it('mutes at once and retries every second', () => {
    const failed = failAt(initialInputState(true), 1000);
    expect(failed.state.on).toBe(false);
    expect(failed.state.recovery).not.toBeNull();
    expect(failed.commands).toEqual([{ type: 'apply', seq: 1, enabled: false }]);
    const first = play(failed.state, { type: 'tick', now: 1000 });
    expect(first.commands).toEqual([{ type: 'attempt', seq: 2, attempt: 1 }]);
    // No second attempt while the first is in flight.
    expect(play(first.state, { type: 'tick', now: 1500 }).commands).toEqual([]);
    const missed = play(first.state, { type: 'attempted', seq: 2, ok: false, now: 1200 });
    expect(
      play(missed.state, { type: 'tick', now: 1200 + DEVICE_RETRY_INTERVAL_MS - 1 }).commands,
    ).toEqual([]);
    expect(
      play(missed.state, { type: 'tick', now: 1200 + DEVICE_RETRY_INTERVAL_MS }).commands,
    ).toEqual([{ type: 'attempt', seq: 3, attempt: 2 }]);
  });

  it('restores the previous state with no message when a retry succeeds within 5 s', () => {
    for (const previousOn of [true, false]) {
      const failed = failAt(initialInputState(previousOn), 0);
      const attempt = play(failed.state, { type: 'tick', now: 0 });
      const ok = play(attempt.state, {
        type: 'attempted',
        seq: attempt.state.seq,
        ok: true,
        now: 300,
      });
      expect(ok.state.on).toBe(previousOn);
      expect(ok.state.recovery).toBeNull();
      expect(ok.state.latched).toBe(false);
      expect(ok.commands).toEqual([{ type: 'apply', seq: ok.state.seq, enabled: previousOn }]);
    }
  });

  it('sets the device off, latches it, and names it after 5 s of failed retries', () => {
    let { state } = failAt(initialInputState(true), 0);
    const commands: InputCommand[] = [];
    for (let now = 0; now <= DEVICE_RECOVERY_MS; now += 100) {
      const tick = inputReducer(state, { type: 'tick', now });
      state = tick.state;
      commands.push(...tick.commands);
      const inFlight = state.recovery?.inFlight;
      if (inFlight !== null && inFlight !== undefined) {
        state = inputReducer(state, { type: 'attempted', seq: inFlight, ok: false, now }).state;
      }
    }
    expect(commands.filter((c) => c.type === 'attempt')).toHaveLength(5);
    expect(commands.at(-1)).toEqual({ type: 'notice', reason: 'failed' });
    expect(state).toMatchObject({ on: false, latched: true, recovery: null });
    // A device that comes back stays off until the User turns it on.
    expect(play(state, { type: 'failed', now: 9000 }).state).toBe(state);
    expect(play(state, { type: 'tick', now: 9000 }).commands).toEqual([]);
    const turnedOn = play(state, { type: 'toggle' });
    expect(turnedOn.state).toMatchObject({ on: true, latched: false });
  });

  it('gives up at 5 s even when an attempt hangs, and ignores its late answer', () => {
    const failed = failAt(initialInputState(true), 0);
    const hanging = play(failed.state, { type: 'tick', now: 0 });
    const seq = hanging.state.seq;
    const gaveUp = play(hanging.state, { type: 'tick', now: DEVICE_RECOVERY_MS });
    expect(gaveUp.state.latched).toBe(true);
    expect(play(gaveUp.state, { type: 'attempted', seq, ok: true, now: 6000 }).state).toBe(
      gaveUp.state,
    );
  });

  it('recovers a device that fails to start when turned on, restoring "on"', () => {
    const toggled = play(initialInputState(false), { type: 'toggle' });
    const failed = play(toggled.state, {
      type: 'applied',
      seq: toggled.state.seq,
      enabled: true,
      outcome: 'failed',
      now: 0,
    });
    expect(failed.state.on).toBe(false);
    expect(failed.state.recovery?.previousOn).toBe(true);
  });

  it('lets the User turn the device on during recovery, which ends it', () => {
    const failed = failAt(initialInputState(true), 0);
    const toggled = play(failed.state, { type: 'toggle' });
    expect(toggled.state).toMatchObject({ on: true, recovery: null });
  });
});

describe('recoveryDeviceId', () => {
  it('tries the selected device first, then the others in turn', () => {
    const ids = ['a', 'b', 'c'];
    expect([1, 2, 3, 4].map((n) => recoveryDeviceId('b', ids, n))).toEqual(['b', 'c', 'a', 'b']);
  });

  it('starts from the first reported device when the selected one is gone', () => {
    expect(recoveryDeviceId('gone', ['a', 'b'], 1)).toBe('a');
  });

  it('retries the selected device when nothing is reported', () => {
    expect(recoveryDeviceId('x', [], 2)).toBe('x');
    expect(recoveryDeviceId(null, [''], 1)).toBeNull();
  });
});
