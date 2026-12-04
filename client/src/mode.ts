import { selectMode, type ClientMode, type ModeInput } from '@hollowmere/shared';

/** Reads the browser's input facts once (Req 33.1, 33.2). */
export function readModeInput(win: Window = window): ModeInput {
  const touch = (win.navigator.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in win;
  const finePointer = win.matchMedia('(any-pointer: fine)').matches;
  return { touch, finePointer, viewportWidth: win.innerWidth };
}

let current: ClientMode | null = null;

/**
 * Chooses the mode once and keeps it for the page session (Req 33.3): later calls return
 * the first answer, even after a resize or rotation. Only a reload re-evaluates.
 */
export function initMode(input: ModeInput = readModeInput()): ClientMode {
  current ??= selectMode(input);
  return current;
}

/** The mode chosen at load; standard mode if `initMode` has not run (tests, SSR). */
export function getMode(): ClientMode {
  return current ?? 'full';
}

/**
 * A touch-only device: the browser reports touch input and no mouse or trackpad pointer
 * (Req 57.1, 57.2). Unlike basic mode, the viewport width does not matter.
 */
export function isTouchOnly(input: ModeInput): boolean {
  return input.touch && !input.finePointer;
}

let touchOnly: boolean | null = null;

/**
 * Whether the on-screen Joystick may show (Req 57.1, 57.2), read from the browser once and
 * kept for the page session like the mode. False without a window (tests, SSR).
 */
export function getTouchOnly(): boolean {
  if (touchOnly === null) {
    try {
      touchOnly = typeof window === 'undefined' ? false : isTouchOnly(readModeInput(window));
    } catch {
      touchOnly = false;
    }
  }
  return touchOnly;
}

/** Marks `<html data-touch-only>` so CSS can size touch chrome (Req 58.5). */
export function applyTouchOnlyAttribute(root: HTMLElement, touchOnly: boolean): void {
  root.dataset['touchOnly'] = String(touchOnly);
}

/** Marks `<html data-mode>` so CSS can adapt the chrome. */
export function applyModeAttribute(root: HTMLElement, mode: ClientMode): void {
  root.dataset['mode'] = mode;
}
