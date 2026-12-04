import { describe, expect, it } from 'vitest';
import {
  coalesceCorrection,
  CORRECTION_WINDOW_MS,
  INITIAL_CORRECTION_STATE,
  nextCorrectionAt,
  type CorrectionState,
} from './correction';

const A = { col: 1, row: 1 };
const B = { col: 2, row: 1 };

describe('coalesceCorrection', () => {
  it('sends the first rejection at once', () => {
    const step = coalesceCorrection(INITIAL_CORRECTION_STATE, {
      type: 'rejected',
      at: 1000,
      authoritative: A,
    });
    expect(step.send).toEqual(A);
    expect(step.state).toEqual({ lastSentAt: 1000, pending: false, latest: A });
    expect(nextCorrectionAt(step.state)).toBeNull();
  });

  it('holds rejections inside the window and sends one combined correction with the latest Tile', () => {
    let s: CorrectionState = coalesceCorrection(INITIAL_CORRECTION_STATE, {
      type: 'rejected',
      at: 1000,
      authoritative: A,
    }).state;
    const second = coalesceCorrection(s, { type: 'rejected', at: 1050, authoritative: A });
    expect(second.send).toBeNull();
    const third = coalesceCorrection(second.state, {
      type: 'rejected',
      at: 1100,
      authoritative: B,
    });
    expect(third.send).toBeNull();
    s = third.state;
    expect(s).toEqual({ lastSentAt: 1000, pending: true, latest: B });
    expect(nextCorrectionAt(s)).toBe(1000 + CORRECTION_WINDOW_MS);

    // A timer that fires early sends nothing and keeps the state pending.
    const early = coalesceCorrection(s, { type: 'tick', at: 1149 });
    expect(early.send).toBeNull();
    expect(early.state.pending).toBe(true);

    const fired = coalesceCorrection(s, { type: 'tick', at: 1150 });
    expect(fired.send).toEqual(B);
    expect(fired.state).toEqual({ lastSentAt: 1150, pending: false, latest: B });
  });

  it('sends a rejection at once when the window since the last correction has passed', () => {
    const s = { lastSentAt: 1000, pending: false, latest: A };
    expect(coalesceCorrection(s, { type: 'rejected', at: 1150, authoritative: B }).send).toEqual(B);
  });

  it('treats a rejection timestamped before the last send as inside the window', () => {
    const s = { lastSentAt: 1000, pending: false, latest: A };
    const step = coalesceCorrection(s, { type: 'rejected', at: 900, authoritative: B });
    expect(step.send).toBeNull();
    expect(step.state.pending).toBe(true);
  });

  it('ignores a tick with nothing pending', () => {
    const s = { lastSentAt: 1000, pending: false, latest: A };
    const step = coalesceCorrection(s, { type: 'tick', at: 5000 });
    expect(step.send).toBeNull();
    expect(step.state).toBe(s);
  });

  it('honours a custom window length', () => {
    const s = coalesceCorrection(
      INITIAL_CORRECTION_STATE,
      { type: 'rejected', at: 0, authoritative: A },
      50,
    ).state;
    expect(coalesceCorrection(s, { type: 'rejected', at: 50, authoritative: A }, 50).send).toEqual(
      A,
    );
  });
});
