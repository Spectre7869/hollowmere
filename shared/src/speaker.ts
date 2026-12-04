/**
 * Active_Speaker classification (Req 17.1, 17.2, 17.5, 17.7, 17.8). Pure: callers feed
 * sampled microphone levels with explicit timestamps (ms), one timeline per User.
 *
 * - A level is *above* the Speech_Detection_Threshold when it is strictly greater than
 *   −45 dBFS. A level at exactly −45 dBFS, −Infinity (silence), or NaN is not above.
 * - Levels are sampled: each sample holds until the next one. A run of above samples
 *   starts at its first sample, so a User becomes an Active_Speaker only once a sample
 *   arrives at least 100 ms after the run started (never early). Likewise, a run of
 *   not-above samples must last 500 ms before the User stops being an Active_Speaker.
 * - A User with no level (microphone off, or no longer in the local User's call) is
 *   dropped from the table at once, so the indicator clears without the 500 ms wait
 *   (Req 17.7), and a later return starts a fresh 100 ms onset.
 * - Each User's state depends only on that User's own samples (Req 17.8).
 */

/** Speech_Detection_Threshold in dBFS (Req 17.1). */
export const SPEECH_DETECTION_THRESHOLD_DBFS = -45;
/** How long the level must stay above the threshold to start speaking (Req 17.2). */
export const SPEECH_ONSET_MS = 100;
/** How long the level must stay below the threshold to stop speaking (Req 17.5). */
export const SPEECH_RELEASE_MS = 500;

/**
 * A linear amplitude (0–1, where 1 is full scale) in dBFS: 20·log10(level). Zero, negative,
 * and NaN levels are silence (−Infinity). Values above 1 give positive dBFS.
 */
export function linearToDbfs(level: number): number {
  if (!(level > 0)) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(level);
}

/** Root-mean-square amplitude (0–1 for samples in [−1, 1]) of time-domain samples. */
export function rmsAmplitude(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

/** True when `dbfs` is strictly above the Speech_Detection_Threshold. */
export function isAboveSpeechThreshold(dbfs: number): boolean {
  return dbfs > SPEECH_DETECTION_THRESHOLD_DBFS;
}

export interface SpeakerState {
  speaking: boolean;
  /** Time of the first sample of the current above-threshold run, or null. */
  aboveSince: number | null;
  /** Time of the first sample of the current not-above run, or null. */
  belowSince: number | null;
  /** Time of the latest sample; earlier timestamps are treated as this time. */
  lastAt: number;
}

/** Advances one User's state with a level sample (dBFS) taken at `now`. */
export function stepSpeaker(
  prev: SpeakerState | undefined,
  dbfs: number,
  now: number,
): SpeakerState {
  const at = prev === undefined ? now : Math.max(now, prev.lastAt);
  const speaking = prev?.speaking ?? false;
  if (isAboveSpeechThreshold(dbfs)) {
    const aboveSince = prev?.aboveSince ?? at;
    return {
      speaking: speaking || at - aboveSince >= SPEECH_ONSET_MS,
      aboveSince,
      belowSince: null,
      lastAt: at,
    };
  }
  const belowSince = prev?.belowSince ?? at;
  return {
    speaking: speaking && at - belowSince < SPEECH_RELEASE_MS,
    aboveSince: null,
    belowSince,
    lastAt: at,
  };
}

export type SpeakerTable = ReadonlyMap<string, SpeakerState>;

/**
 * Advances every User with a level in `levels` (User id → dBFS) to `now`. Users missing
 * from `levels` are dropped, which clears them at once (Req 17.7).
 */
export function stepSpeakers(
  prev: SpeakerTable,
  levels: ReadonlyMap<string, number>,
  now: number,
): Map<string, SpeakerState> {
  const next = new Map<string, SpeakerState>();
  for (const [userId, dbfs] of levels) next.set(userId, stepSpeaker(prev.get(userId), dbfs, now));
  return next;
}

/** The Active_Speakers in `table`, sorted by User id. */
export function activeSpeakers(table: SpeakerTable): string[] {
  const out: string[] = [];
  for (const [userId, state] of table) if (state.speaking) out.push(userId);
  return out.sort();
}
