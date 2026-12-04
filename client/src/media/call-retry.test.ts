import { describe, expect, it } from 'vitest';
import {
  CONNECT_TIMEOUT_MS,
  failedPeers,
  RETRY_GIVE_UP_MS,
  RETRY_OFFSETS_MS,
  RETRY_WINDOW_MS,
  stepCalls,
  type CallTable,
} from './call-retry';

const set = (...ids: string[]) => new Set(ids);

/** Steps the table at each time and collects every retry. */
function run(
  times: number[],
  desired: (t: number) => Set<string>,
  connected: (t: number) => Set<string>,
) {
  let table: CallTable = new Map();
  const retries: Array<[number, string]> = [];
  for (const now of times) {
    const step = stepCalls(table, { desired: desired(now), connected: connected(now), now });
    table = step.table;
    for (const id of step.retry) retries.push([now, id]);
  }
  return { table, retries };
}

const every100 = (until: number) => Array.from({ length: until / 100 + 1 }, (_, i) => i * 100);

describe('stepCalls', () => {
  it('keeps the retry offsets and give-up time inside the 10 s window', () => {
    expect(RETRY_OFFSETS_MS).toHaveLength(3);
    expect(Math.max(...RETRY_OFFSETS_MS)).toBeLessThan(RETRY_GIVE_UP_MS);
    expect(RETRY_GIVE_UP_MS).toBeLessThanOrEqual(RETRY_WINDOW_MS);
  });

  it('marks a connected desired peer connected and never retries it', () => {
    const { table, retries } = run(
      every100(3000),
      () => set('a'),
      () => set('a'),
    );
    expect(table.get('a')?.phase).toBe('connected');
    expect(retries).toEqual([]);
  });

  it('retries a call that does not connect in 2 s 3 times, then shows the indicator (Req 13.10)', () => {
    const { table, retries } = run(
      every100(20_000),
      () => set('a'),
      () => set(),
    );
    const start = CONNECT_TIMEOUT_MS;
    expect(retries).toEqual(RETRY_OFFSETS_MS.map((o) => [start + o, 'a']));
    expect(table.get('a')?.phase).toBe('failed');
    expect(failedPeers(table)).toEqual(['a']);
  });

  it('does not show the indicator before all 3 retries have failed', () => {
    const { table } = run(
      every100(CONNECT_TIMEOUT_MS + RETRY_GIVE_UP_MS - 100),
      () => set('a'),
      () => set(),
    );
    expect(table.get('a')?.phase).toBe('retrying');
    expect(failedPeers(table)).toEqual([]);
  });

  it('retries a dropped call at once and recovers when it reconnects', () => {
    const connected = (t: number) => (t < 1000 || t >= 4000 ? set('a') : set());
    const { table, retries } = run(every100(6000), () => set('a'), connected);
    // Dropped at 1000 (first retry at once); back at 4000, before the second retry is due.
    expect(retries).toEqual([[1000, 'a']]);
    expect(table.get('a')?.phase).toBe('connected');
  });

  it('stops retrying and shows no indicator once the peer leaves the desired set (Req 13.11)', () => {
    const desired = (t: number) => (t < 3500 ? set('a') : set());
    const { table, retries } = run(every100(20_000), desired, () => set());
    expect(retries).toEqual([[2000, 'a']]);
    expect(table.has('a')).toBe(false);
    expect(failedPeers(table)).toEqual([]);
  });

  it('clears an indicator that is already shown when the peer leaves the set', () => {
    const desired = (t: number) => (t < 15_000 ? set('a') : set());
    const shown = run(every100(14_000), desired, () => set());
    expect(failedPeers(shown.table)).toEqual(['a']);
    const step = stepCalls(shown.table, { desired: set(), connected: set(), now: 15_000 });
    expect(failedPeers(step.table)).toEqual([]);
  });

  it('keeps each peer independent', () => {
    const { table } = run(
      every100(20_000),
      () => set('a', 'b'),
      () => set('b'),
    );
    expect(table.get('a')?.phase).toBe('failed');
    expect(table.get('b')?.phase).toBe('connected');
  });
});
