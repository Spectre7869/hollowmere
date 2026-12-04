import { describe, expect, it } from 'vitest';
import {
  ROOM_CALL_CONNECT_MS,
  ROOM_CALL_OUTSIDE,
  ROOM_CALL_RETRY_INTERVAL_MS,
  retryRoomCall,
  roomCallFailed,
  stepRoomCall,
  type RoomCallObservation,
  type RoomCallState,
} from './room-call';

const ROOM = 'The Library';

/** Steps every 100 ms from `from` to `to` and returns the state and the retry times. */
function run(
  start: RoomCallState,
  from: number,
  to: number,
  obs: (t: number) => Omit<RoomCallObservation, 'now'>,
) {
  let state = start;
  const retries: number[] = [];
  for (let t = from; t <= to; t += 100) {
    const step = stepRoomCall(state, { ...obs(t), now: t });
    state = step.state;
    if (step.retry) retries.push(t);
  }
  return { state, retries };
}

const failing = () => ({ areaId: ROOM, hasMembers: true, connected: false });

describe('stepRoomCall (Req 18.10)', () => {
  it('retries 3 times at 2 s intervals after a 2 s connect timeout, then shows the error', () => {
    const { state, retries } = run(ROOM_CALL_OUTSIDE, 0, 20_000, failing);
    expect(retries).toEqual([2000, 4000, 6000]);
    expect(roomCallFailed(state)).toBe(true);
    // The error shows one interval after the last retry, not before.
    expect(roomCallFailed(run(ROOM_CALL_OUTSIDE, 0, 7900, failing).state)).toBe(false);
    expect(roomCallFailed(run(ROOM_CALL_OUTSIDE, 0, 8000, failing).state)).toBe(true);
  });

  it('makes no automatic retries after the error shows', () => {
    const failed = run(ROOM_CALL_OUTSIDE, 0, 8000, failing).state;
    expect(run(failed, 8100, 60_000, failing).retries).toEqual([]);
  });

  it('"Try again" starts the retries again, the first one at once', () => {
    const failed = run(ROOM_CALL_OUTSIDE, 0, 8000, failing).state;
    const manual = retryRoomCall(failed, 10_000);
    expect(manual.retry).toBe(true);
    expect(roomCallFailed(manual.state)).toBe(false);
    const { state, retries } = run(manual.state, 10_100, 20_000, failing);
    expect(retries).toEqual([12_000, 14_000]);
    expect(roomCallFailed(state)).toBe(true);
  });

  it('"Try again" does nothing unless the call failed', () => {
    const connecting = stepRoomCall(ROOM_CALL_OUTSIDE, { ...failing(), now: 0 }).state;
    expect(retryRoomCall(connecting, 100)).toEqual({ state: connecting, retry: false });
  });

  it('clears the error when the call connects', () => {
    const failed = run(ROOM_CALL_OUTSIDE, 0, 8000, failing).state;
    const step = stepRoomCall(failed, {
      areaId: ROOM,
      hasMembers: true,
      connected: true,
      now: 9000,
    });
    expect(step.state.phase).toBe('connected');
    expect(roomCallFailed(step.state)).toBe(false);
  });

  it('restarts the retries when the User leaves and re-enters the Private_Area', () => {
    const failed = run(ROOM_CALL_OUTSIDE, 0, 8000, failing).state;
    const left = stepRoomCall(failed, {
      areaId: '',
      hasMembers: false,
      connected: false,
      now: 9000,
    });
    expect(left.state).toEqual(ROOM_CALL_OUTSIDE);
    const { retries } = run(left.state, 10_000, 30_000, failing);
    expect(retries).toEqual([12_000, 14_000, 16_000]);
  });

  it('restarts when the User moves into a different Private_Area', () => {
    const failed = run(ROOM_CALL_OUTSIDE, 0, 8000, failing).state;
    const other = stepRoomCall(failed, { ...failing(), areaId: 'Focus Room', now: 9000 });
    expect(other.state).toMatchObject({ areaId: 'Focus Room', phase: 'connecting' });
  });

  it('has no call and no error while the User is alone in the room', () => {
    const alone = () => ({ areaId: ROOM, hasMembers: false, connected: false });
    const { state, retries } = run(ROOM_CALL_OUTSIDE, 0, 30_000, alone);
    expect(state.phase).toBe('alone');
    expect(retries).toEqual([]);
    // A member arrives at 30 s: the call gets its own 2 s to connect from then.
    const { retries: later } = run(state, 30_100, 40_000, failing);
    expect(later[0]).toBe(30_100 + ROOM_CALL_CONNECT_MS);
  });

  it('clears the error when the other members leave', () => {
    const failed = run(ROOM_CALL_OUTSIDE, 0, 8000, failing).state;
    const step = stepRoomCall(failed, {
      areaId: ROOM,
      hasMembers: false,
      connected: false,
      now: 9000,
    });
    expect(roomCallFailed(step.state)).toBe(false);
  });

  it('retries at once when a connected call drops', () => {
    const connected = stepRoomCall(ROOM_CALL_OUTSIDE, {
      areaId: ROOM,
      hasMembers: true,
      connected: true,
      now: 0,
    }).state;
    const { retries } = run(connected, 5000, 20_000, failing);
    expect(retries).toEqual([
      5000,
      5000 + ROOM_CALL_RETRY_INTERVAL_MS,
      5000 + 2 * ROOM_CALL_RETRY_INTERVAL_MS,
    ]);
  });
});
