/**
 * Private_Area_Call retry state machine (Req 18.10). Pure, with explicit timestamps.
 *
 * While the local User is inside a Private_Area, its desired peer set (from the
 * Media_Service) holds exactly its co-members without Do Not Disturb (Req 18.2, 18.6), and
 * the room call is connected when at least one of them is connected.
 *
 * - Outside every Private_Area (`areaId` ''): no room call, no error.
 * - Entering a Private_Area, or a different one, starts fresh: `connecting`.
 * - No other members (`alone`): there is no call to make, so nothing retries and no error
 *   shows; when a member arrives, the call starts `connecting` from then.
 * - Not connected `ROOM_CALL_CONNECT_MS` after it started: up to `ROOM_CALL_RETRY_LIMIT`
 *   retries, `ROOM_CALL_RETRY_INTERVAL_MS` apart, the first at once. If the call is still not
 *   connected one interval after the last retry, it is `failed`: automatic retries stop
 *   and the error with its "Try again" button shows.
 * - "Try again" (`retryRoomCall`) starts the retries again from a failed call.
 * - A connection seen in any phase is `connected` and clears the error. A connected call
 *   that drops starts the retries again at once.
 * - Leaving and re-entering the Private_Area restarts the retries.
 */

/** Time the room call has to connect after entering before it retries (Req 18.10). */
export const ROOM_CALL_CONNECT_MS = 2000;
/** Retries before the error shows (Req 18.10). */
export const ROOM_CALL_RETRY_LIMIT = 3;
/** Time between retries, and after the last retry before the error shows (Req 18.10). */
export const ROOM_CALL_RETRY_INTERVAL_MS = 2000;

export const ROOM_CALL_ERROR_MESSAGE = 'The room call could not connect.';
export const ROOM_CALL_RETRY_LABEL = 'Try again';

export type RoomCallPhase =
  'outside' | 'alone' | 'connecting' | 'retrying' | 'failed' | 'connected';

export interface RoomCallState {
  /** The Private_Area the local User is in, or '' outside every Private_Area. */
  areaId: string;
  phase: RoomCallPhase;
  /** When the current phase started. */
  since: number;
  /** Retries made in the current `retrying` phase. */
  attempts: number;
}

export interface RoomCallObservation {
  /** The local Presence's inPrivateAreaId. */
  areaId: string;
  /** At least one co-member is in the desired peer set. */
  hasMembers: boolean;
  /** At least one desired co-member's call is connected. */
  connected: boolean;
  now: number;
}

export interface RoomCallStep {
  state: RoomCallState;
  /** Retry the room call now: reconnect every unconnected co-member. */
  retry: boolean;
}

export const ROOM_CALL_OUTSIDE: RoomCallState = {
  areaId: '',
  phase: 'outside',
  since: 0,
  attempts: 0,
};

const enter = (state: RoomCallState, phase: RoomCallPhase, now: number): RoomCallState =>
  state.phase === phase ? state : { areaId: state.areaId, phase, since: now, attempts: 0 };

/** Makes the next retry when it is due, or fails after the last one. */
function stepRetrying(state: RoomCallState, now: number): RoomCallStep {
  const elapsed = now - state.since;
  if (state.attempts < ROOM_CALL_RETRY_LIMIT) {
    if (elapsed >= state.attempts * ROOM_CALL_RETRY_INTERVAL_MS) {
      return { state: { ...state, attempts: state.attempts + 1 }, retry: true };
    }
    return { state, retry: false };
  }
  if (elapsed >= ROOM_CALL_RETRY_LIMIT * ROOM_CALL_RETRY_INTERVAL_MS) {
    return { state: { ...state, phase: 'failed', since: now }, retry: false };
  }
  return { state, retry: false };
}

/** Advances the room call to `obs.now`. */
export function stepRoomCall(state: RoomCallState, obs: RoomCallObservation): RoomCallStep {
  const { now } = obs;
  if (obs.areaId === '') return { state: ROOM_CALL_OUTSIDE, retry: false };
  let current = state;
  if (current.areaId !== obs.areaId) {
    current = { areaId: obs.areaId, phase: 'connecting', since: now, attempts: 0 };
  }
  if (!obs.hasMembers) return { state: enter(current, 'alone', now), retry: false };
  if (obs.connected) return { state: enter(current, 'connected', now), retry: false };
  switch (current.phase) {
    case 'outside':
    case 'alone':
      return { state: enter(current, 'connecting', now), retry: false };
    case 'connecting':
      if (now - current.since < ROOM_CALL_CONNECT_MS) return { state: current, retry: false };
      return stepRetrying(enter(current, 'retrying', now), now);
    case 'connected':
      return stepRetrying(enter(current, 'retrying', now), now);
    case 'retrying':
      return stepRetrying(current, now);
    case 'failed':
      return { state: current, retry: false };
  }
}

/** "Try again": restarts the retries of a failed room call, the first one now. */
export function retryRoomCall(state: RoomCallState, now: number): RoomCallStep {
  if (state.phase !== 'failed') return { state, retry: false };
  return stepRetrying(enter(state, 'retrying', now), now);
}

/** Whether the room-call error with its "Try again" button shows. */
export function roomCallFailed(state: RoomCallState): boolean {
  return state.phase === 'failed';
}
