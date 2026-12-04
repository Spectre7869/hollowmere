import { describe, expect, it } from 'vitest';
import {
  checkPending,
  INITIAL_PREDICTION,
  onAuthoritativePatch,
  onCorrection,
  PENDING_TIMEOUT_MS,
  predictStep,
  startPrediction,
  type PredictionState,
} from './prediction';

const spawn = { col: 5, row: 5, direction: 'south' as const, seq: 10 };

function walking(): PredictionState {
  // The client predicted two steps east from the spawn Tile.
  let state = startPrediction(spawn);
  state = predictStep(state, { col: 6, row: 5 }, 0);
  state = predictStep(state, { col: 7, row: 5 }, 250);
  return state;
}

describe('prediction: patches', () => {
  it('starts from the first local Presence without reconciling', () => {
    const result = onAuthoritativePatch(INITIAL_PREDICTION, spawn);
    expect(result.reconcile).toBeNull();
    expect(result.state.authoritative).toEqual({ tile: { col: 5, row: 5 }, direction: 'south' });
  });

  it('confirms predicted steps in order without reconciling', () => {
    const first = onAuthoritativePatch(walking(), { col: 6, row: 5, direction: 'east', seq: 11 });
    expect(first.reconcile).toBeNull();
    expect(first.state.pending.map((p) => p.tile)).toEqual([{ col: 7, row: 5 }]);
    const second = onAuthoritativePatch(first.state, {
      col: 7,
      row: 5,
      direction: 'east',
      seq: 12,
    });
    expect(second.reconcile).toBeNull();
    expect(second.state.pending).toEqual([]);
  });

  it('ignores a patch that only changed another field', () => {
    const result = onAuthoritativePatch(walking(), { ...spawn, seq: 11 });
    expect(result.reconcile).toBeNull();
    expect(result.state.pending).toHaveLength(2);
  });

  it('reconciles when the server shows a Tile the client did not predict (Req 9.8)', () => {
    const result = onAuthoritativePatch(walking(), {
      col: 5,
      row: 6,
      direction: 'south',
      seq: 11,
    });
    expect(result.reconcile).toEqual({ tile: { col: 5, row: 6 }, direction: 'south' });
    expect(result.state.pending).toEqual([]);
  });

  it('reconciles an idle client that the server moved', () => {
    const result = onAuthoritativePatch(startPrediction(spawn), {
      col: 9,
      row: 9,
      direction: 'west',
      seq: 11,
    });
    expect(result.reconcile).toEqual({ tile: { col: 9, row: 9 }, direction: 'west' });
  });

  it('ignores a patch older than the latest one seen', () => {
    const result = onAuthoritativePatch(walking(), { col: 1, row: 1, direction: 'north', seq: 9 });
    expect(result.reconcile).toBeNull();
    expect(result.state).toEqual(walking());
  });
});

describe('prediction: corrections', () => {
  it('reconciles to the corrected Tile and drops every pending step (Req 10.8)', () => {
    const result = onCorrection(walking(), { ...spawn });
    expect(result.reconcile).toEqual({ tile: { col: 5, row: 5 }, direction: 'south' });
    expect(result.state.pending).toEqual([]);
  });

  it('changes nothing for a repeated correction once the client already stands there', () => {
    const first = onCorrection(walking(), { ...spawn });
    const second = onCorrection(first.state, { ...spawn });
    expect(second.reconcile).toBeNull();
  });

  it('ignores a correction older than the latest patch', () => {
    const confirmed = onAuthoritativePatch(walking(), {
      col: 6,
      row: 5,
      direction: 'east',
      seq: 12,
    });
    expect(onCorrection(confirmed.state, { ...spawn, seq: 11 }).reconcile).toBeNull();
  });

  it('does nothing before the local Presence arrived', () => {
    expect(onCorrection(INITIAL_PREDICTION, spawn)).toEqual({
      state: INITIAL_PREDICTION,
      reconcile: null,
    });
  });
});

describe('prediction: unanswered steps', () => {
  it('falls back to the authoritative Tile once the oldest step times out', () => {
    const state = walking();
    expect(checkPending(state, PENDING_TIMEOUT_MS - 1).reconcile).toBeNull();
    const result = checkPending(state, PENDING_TIMEOUT_MS);
    expect(result.reconcile).toEqual({ tile: { col: 5, row: 5 }, direction: 'south' });
    expect(result.state.pending).toEqual([]);
  });

  it('does nothing with no pending step', () => {
    const state = startPrediction(spawn);
    expect(checkPending(state, 1e9)).toEqual({ state, reconcile: null });
  });
});
