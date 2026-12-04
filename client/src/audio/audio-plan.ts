/**
 * Pure gain planning for the Audio_Engine (Req 27.4, 28.3, 28.4, 28.6). Every plan is a
 * linear ramp with explicit timestamps in seconds, so the rules for fades, defaults, and
 * caps are testable without Web Audio. The engine schedules the ramps on `GainNode`s.
 */

/** Default playback volume of ambient audio and UI sounds: 40% of maximum output (Req 28.4). */
export const DEFAULT_VOLUME = 0.4;
/** No individual ambient or UI sound plays above this gain while the default is in effect. */
export const DEFAULT_SOUND_CAP = 0.4;

/** Ambient fade-in: 2 to 5 seconds (Req 28.3). */
export const AMBIENT_FADE_IN_MIN_S = 2;
export const AMBIENT_FADE_IN_MAX_S = 5;
export const AMBIENT_FADE_IN_S = 3;
/** Ambient fade-out: 0.5 to 2 seconds (Req 28.6). */
export const AMBIENT_FADE_OUT_MIN_S = 0.5;
export const AMBIENT_FADE_OUT_MAX_S = 2;
export const AMBIENT_FADE_OUT_S = 1;

/** Lights_On_Mode: every sound starts with a fade-in of at least 500 ms (Req 27.4). */
export const LIGHTS_ON_MIN_FADE_IN_S = 0.5;
/** Outside Lights_On_Mode a UI sound still gets a tiny attack so it never clicks. */
export const UI_ATTACK_S = 0.01;

/** Per-sound gain caps, by sound id. Anything not listed uses `DEFAULT_SOUND_CAP`. */
export const SOUND_CAPS: Readonly<Record<string, number>> = {
  ambient: DEFAULT_SOUND_CAP,
  'wax-seal': DEFAULT_SOUND_CAP,
  'panel-open': DEFAULT_SOUND_CAP,
  'panel-close': DEFAULT_SOUND_CAP,
  'chat-ping': DEFAULT_SOUND_CAP,
  'dm-letter': DEFAULT_SOUND_CAP,
  'room-enter': DEFAULT_SOUND_CAP,
  knock: DEFAULT_SOUND_CAP,
  ring: DEFAULT_SOUND_CAP,
};

/**
 * The UI sound each quick-interaction letter plays (Req 44.8, 45.3, 46.11): a Wave letter
 * the `chat-ping`, a Knock letter the `knock`, and a Ring_Letter the `ring` sound. Keys are
 * the bus events that bring the letters; sounds play only while UI sounds are on.
 */
export const QUICK_ACTION_SOUNDS = Object.freeze({
  'wave:received': 'chat-ping',
  'knock:heard': 'knock',
  'ring:received': 'ring',
} as const);

/** A linear gain ramp from `startValue` at `startTime` to `endValue` at `endTime`. */
export interface GainRamp {
  startTime: number;
  startValue: number;
  endTime: number;
  endValue: number;
}

export interface PlanOptions {
  lightsOn: boolean;
  /** Requested volume in [0, 1]; defaults to `DEFAULT_VOLUME`. Always capped per sound. */
  volume?: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The gain a sound plays at: the requested volume, never above the sound's cap. */
export function soundGain(soundId: string, volume: number = DEFAULT_VOLUME): number {
  const cap = SOUND_CAPS[soundId] ?? DEFAULT_SOUND_CAP;
  return clamp(Number.isFinite(volume) ? volume : DEFAULT_VOLUME, 0, cap);
}

/** The gain of `ramp` at `time` (held at the ends). */
export function gainAt(ramp: GainRamp, time: number): number {
  if (time <= ramp.startTime) return ramp.startValue;
  if (time >= ramp.endTime) return ramp.endValue;
  const f = (time - ramp.startTime) / (ramp.endTime - ramp.startTime);
  return ramp.startValue + (ramp.endValue - ramp.startValue) * f;
}

/**
 * Ambient fade-in: from the current level (0 when nothing plays) up to the target over
 * 2 to 5 seconds, never decreasing (Req 28.3).
 */
export function planAmbientFadeIn(
  now: number,
  fromLevel: number,
  options: PlanOptions,
  durationS: number = AMBIENT_FADE_IN_S,
): GainRamp {
  const target = soundGain('ambient', options.volume);
  const duration = clamp(durationS, AMBIENT_FADE_IN_MIN_S, AMBIENT_FADE_IN_MAX_S);
  return {
    startTime: now,
    startValue: Math.min(Math.max(fromLevel, 0), target),
    endTime: now + duration,
    endValue: target,
  };
}

/** Ambient fade-out: from the current level to 0 over 0.5 to 2 seconds (Req 28.6). */
export function planAmbientFadeOut(
  now: number,
  fromLevel: number,
  durationS: number = AMBIENT_FADE_OUT_S,
): GainRamp {
  const duration = clamp(durationS, AMBIENT_FADE_OUT_MIN_S, AMBIENT_FADE_OUT_MAX_S);
  return {
    startTime: now,
    startValue: Math.max(fromLevel, 0),
    endTime: now + duration,
    endValue: 0,
  };
}

/**
 * A UI sound's fade-in from silence: a 10 ms attack normally, and at least 500 ms in
 * Lights_On_Mode (Req 27.4). The peak is capped per sound (Req 28.4).
 */
export function planUiSound(now: number, soundId: string, options: PlanOptions): GainRamp {
  const fadeIn = options.lightsOn ? LIGHTS_ON_MIN_FADE_IN_S : UI_ATTACK_S;
  return {
    startTime: now,
    startValue: 0,
    endTime: now + fadeIn,
    endValue: soundGain(soundId, options.volume),
  };
}
