/**
 * Proximity_Call retry state machine (Req 13.10, 13.11). Pure, with explicit timestamps.
 *
 * Eligibility is the desired peer set the Media_Service last pushed (`media:peers`): a
 * peer is in it exactly while the pair meets the connect or keep conditions.
 *
 * Per peer:
 * - A peer that leaves the desired set is dropped from the table: pending retries stop and
 *   no failure indicator shows, including one already shown (Req 13.11).
 * - A newly desired peer is `connecting`. If its call is not connected within
 *   `CONNECT_TIMEOUT_MS`, or a `connected` call drops, the peer is `retrying`.
 * - Retrying makes `RETRY_LIMIT` attempts at `RETRY_OFFSETS_MS` from the start of the
 *   retry window. If the call is still not connected `RETRY_GIVE_UP_MS` after the window
 *   started (inside the 10 s limit), the peer is `failed` and its Portrait_Bar frame shows
 *   the connection-failed indicator (Req 13.10). There are no automatic retries after
 *   that; a call that connects later clears the indicator.
 * - A connection observed in any phase makes the peer `connected`.
 */

/** Time a desired call has to connect before it counts as failed (Req 13.10). */
export const CONNECT_TIMEOUT_MS = 2000;
/** Retries per failure (Req 13.10). */
export const RETRY_LIMIT = 3;
/** All retries of one failure happen within this window (Req 13.10). */
export const RETRY_WINDOW_MS = 10_000;
/** When each retry starts, from the start of the retry window. */
export const RETRY_OFFSETS_MS: readonly number[] = [0, 3000, 6000];
/** When the last retry counts as failed, from the start of the retry window. */
export const RETRY_GIVE_UP_MS = 9000;

export type CallPhase = 'connecting' | 'connected' | 'retrying' | 'failed';

export interface PeerCall {
  phase: CallPhase;
  /** When the peer entered the current phase. */
  since: number;
  /** Retries made in the current retry window. */
  attempts: number;
}

export type CallTable = ReadonlyMap<string, PeerCall>;

export interface CallObservation {
  /** The desired peer set last pushed by the Media_Service. */
  desired: ReadonlySet<string>;
  /** Peers whose call is connected right now. */
  connected: ReadonlySet<string>;
  now: number;
}

export interface CallStep {
  table: CallTable;
  /** Peers to retry now, in desired-set order. */
  retry: string[];
}

function stepPeer(
  call: PeerCall | undefined,
  connected: boolean,
  now: number,
): { call: PeerCall; retry: boolean } {
  if (connected) {
    if (call?.phase === 'connected') return { call, retry: false };
    return { call: { phase: 'connected', since: now, attempts: 0 }, retry: false };
  }
  let current: PeerCall = call ?? { phase: 'connecting', since: now, attempts: 0 };
  if (
    current.phase === 'connected' ||
    (current.phase === 'connecting' && now - current.since >= CONNECT_TIMEOUT_MS)
  ) {
    current = { phase: 'retrying', since: now, attempts: 0 };
  }
  if (current.phase !== 'retrying') return { call: current, retry: false };
  const offset = RETRY_OFFSETS_MS[current.attempts];
  if (current.attempts < RETRY_LIMIT && offset !== undefined && now - current.since >= offset) {
    return { call: { ...current, attempts: current.attempts + 1 }, retry: true };
  }
  if (current.attempts >= RETRY_LIMIT && now - current.since >= RETRY_GIVE_UP_MS) {
    return { call: { phase: 'failed', since: now, attempts: current.attempts }, retry: false };
  }
  return { call: current, retry: false };
}

/** Advances every peer's call to `obs.now` and lists the peers to retry now. */
export function stepCalls(table: CallTable, obs: CallObservation): CallStep {
  const next = new Map<string, PeerCall>();
  const retry: string[] = [];
  for (const userId of obs.desired) {
    const result = stepPeer(table.get(userId), obs.connected.has(userId), obs.now);
    next.set(userId, result.call);
    if (result.retry) retry.push(userId);
  }
  return { table: next, retry };
}

/** Peers whose Portrait_Bar frame shows the connection-failed indicator, sorted. */
export function failedPeers(table: CallTable): string[] {
  return [...table]
    .filter(([, call]) => call.phase === 'failed')
    .map(([id]) => id)
    .sort();
}
