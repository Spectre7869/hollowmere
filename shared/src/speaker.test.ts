import { describe, expect, it } from 'vitest';
import {
  activeSpeakers,
  isAboveSpeechThreshold,
  linearToDbfs,
  rmsAmplitude,
  SPEECH_DETECTION_THRESHOLD_DBFS,
  SPEECH_ONSET_MS,
  SPEECH_RELEASE_MS,
  stepSpeaker,
  stepSpeakers,
  type SpeakerState,
} from './speaker';

const LOUD = -20;
const QUIET = -60;

/** Feeds `[time, dBFS]` samples to one User and returns `speaking` after each. */
function run(samples: ReadonlyArray<readonly [number, number]>): boolean[] {
  let state: SpeakerState | undefined;
  return samples.map(([t, db]) => {
    state = stepSpeaker(state, db, t);
    return state.speaking;
  });
}

describe('linearToDbfs', () => {
  it('converts linear amplitude with 20·log10', () => {
    expect(linearToDbfs(1)).toBe(0);
    expect(linearToDbfs(0.1)).toBeCloseTo(-20, 10);
    expect(linearToDbfs(10 ** (-45 / 20))).toBeCloseTo(-45, 10);
  });

  it('treats zero, negative, and NaN as silence', () => {
    expect(linearToDbfs(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(linearToDbfs(-0.5)).toBe(Number.NEGATIVE_INFINITY);
    expect(linearToDbfs(Number.NaN)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe('rmsAmplitude', () => {
  it('is the root mean square of the samples', () => {
    expect(rmsAmplitude([])).toBe(0);
    expect(rmsAmplitude([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5, 10);
    expect(rmsAmplitude([1, 0, 0, 0])).toBeCloseTo(0.5, 10);
  });
});

describe('stepSpeaker', () => {
  it('uses a strict −45 dBFS threshold (Req 17.1)', () => {
    expect(SPEECH_DETECTION_THRESHOLD_DBFS).toBe(-45);
    expect(isAboveSpeechThreshold(-45)).toBe(false);
    expect(isAboveSpeechThreshold(-44.9)).toBe(true);
    expect(isAboveSpeechThreshold(Number.NEGATIVE_INFINITY)).toBe(false);
    expect(isAboveSpeechThreshold(Number.NaN)).toBe(false);
    // A level held exactly at the threshold never starts speaking.
    expect(run([0, 50, 100, 150, 200].map((t) => [t, -45] as const))).not.toContain(true);
  });

  it('starts speaking only after 100 ms continuously above (Req 17.2)', () => {
    expect(
      run([
        [1000, LOUD],
        [1050, LOUD],
        [1099, LOUD],
        [1100, LOUD],
      ]),
    ).toEqual([false, false, false, true]);
    expect(SPEECH_ONSET_MS).toBe(100);
  });

  it('restarts the onset when the level dips below', () => {
    expect(
      run([
        [0, LOUD],
        [50, LOUD],
        [90, QUIET],
        [100, LOUD],
        [150, LOUD],
        [200, LOUD],
      ]),
    ).toEqual([false, false, false, false, false, true]);
  });

  it('stops speaking only after 500 ms continuously below (Req 17.5)', () => {
    const speaking: Array<readonly [number, number]> = [
      [0, LOUD],
      [100, LOUD],
    ];
    expect(run([...speaking, [200, QUIET], [699, QUIET], [700, QUIET]])).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
    // Speech in the middle of the silence resets the release timer.
    expect(
      run([...speaking, [200, QUIET], [600, LOUD], [650, QUIET], [1100, QUIET], [1150, QUIET]]),
    ).toEqual([false, true, true, true, true, true, false]);
    expect(SPEECH_RELEASE_MS).toBe(500);
  });

  it('never moves backwards in time', () => {
    let state = stepSpeaker(undefined, LOUD, 500);
    state = stepSpeaker(state, LOUD, 0);
    expect(state).toMatchObject({ speaking: false, aboveSince: 500, lastAt: 500 });
  });
});

describe('stepSpeakers', () => {
  it('classifies each User on its own (Req 17.8)', () => {
    let table = new Map<string, SpeakerState>();
    const step = (t: number, a: number, b: number) => {
      table = stepSpeakers(
        table,
        new Map([
          ['a', a],
          ['b', b],
        ]),
        t,
      );
      return activeSpeakers(table);
    };
    expect(step(0, LOUD, QUIET)).toEqual([]);
    expect(step(50, LOUD, LOUD)).toEqual([]);
    expect(step(100, LOUD, LOUD)).toEqual(['a']);
    expect(step(150, LOUD, LOUD)).toEqual(['a', 'b']);
    // b falls silent; a is unaffected, and b keeps its indicator for 500 ms.
    expect(step(200, LOUD, QUIET)).toEqual(['a', 'b']);
    expect(step(700, LOUD, QUIET)).toEqual(['a']);
  });

  it('clears a User at once when its level goes missing (mute or leave, Req 17.7)', () => {
    let table = new Map<string, SpeakerState>();
    for (const t of [0, 50, 100]) table = stepSpeakers(table, new Map([['a', LOUD]]), t);
    expect(activeSpeakers(table)).toEqual(['a']);
    table = stepSpeakers(table, new Map(), 150);
    expect(activeSpeakers(table)).toEqual([]);
    expect(table.has('a')).toBe(false);
    // Coming back needs a fresh 100 ms onset.
    table = stepSpeakers(table, new Map([['a', LOUD]]), 200);
    expect(activeSpeakers(table)).toEqual([]);
  });
});
