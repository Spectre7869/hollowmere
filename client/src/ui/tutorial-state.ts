/**
 * The first-visit tutorial (Req 58.11): three cards, shown one at a time in order. Each
 * card's condition counts even while an earlier card shows, so a User who opens People
 * first never sees that card. Done states are saved in localStorage; the step count lives
 * in memory only.
 */
import type { SettingsStorage } from '../settings';

export type TutorialStep = 'walk' | 'people' | 'talk';
export const TUTORIAL_STEPS: readonly TutorialStep[] = ['walk', 'people', 'talk'];
export const TUTORIAL_STORAGE_KEY = 'hollowmere.tutorial';
/** The walk card is done after this many Tiles (Req 58.11). */
export const TUTORIAL_WALK_TILES = 3;

export const WALK_JOYSTICK_TEXT = 'Touch and drag anywhere to walk';
export const WALK_TAP_TEXT = 'Tap the floor to walk';
export const WALK_KEYS_TEXT = 'Walk with WASD or arrow keys';
export const PEOPLE_CARD_TEXT = "Tap People to see who's here";
export const TALK_CARD_TEXT = 'Walk up to someone to talk, walk away to end the call';
export const TUTORIAL_SKIP_LABEL = 'Skip';

/** The walk card's text for this device and Joystick setting. */
export function walkCardText(joystickShown: boolean, touchOnly: boolean): string {
  if (joystickShown) return WALK_JOYSTICK_TEXT;
  return touchOnly ? WALK_TAP_TEXT : WALK_KEYS_TEXT;
}

/** The text of `step`'s card. */
export function cardText(step: TutorialStep, joystickShown: boolean, touchOnly: boolean): string {
  switch (step) {
    case 'walk':
      return walkCardText(joystickShown, touchOnly);
    case 'people':
      return PEOPLE_CARD_TEXT;
    case 'talk':
      return TALK_CARD_TEXT;
  }
}

export type TutorialDone = Readonly<Record<TutorialStep, boolean>>;
const NONE_DONE: TutorialDone = { walk: false, people: false, talk: false };

/** The card to show: the first one not done, or null when all are done. */
export function currentCard(done: TutorialDone): TutorialStep | null {
  return TUTORIAL_STEPS.find((s) => !done[s]) ?? null;
}

/** The saved done states; anything missing, malformed, or unreadable is not done. */
export function loadTutorialDone(storage: SettingsStorage | null): TutorialDone {
  try {
    const raw = storage?.getItem(TUTORIAL_STORAGE_KEY);
    if (!raw) return NONE_DONE;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return NONE_DONE;
    const p = parsed as Record<string, unknown>;
    return { walk: p['walk'] === true, people: p['people'] === true, talk: p['talk'] === true };
  } catch {
    return NONE_DONE;
  }
}

/** The tutorial as an external store, the same shape as the settings stores. */
export class TutorialStore {
  private done: TutorialDone;
  private walked = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SettingsStorage | null = null) {
    this.done = loadTutorialDone(storage);
  }

  getSnapshot = (): TutorialDone => this.done;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The local Avatar walked one Tile; the walk card is done after 3. */
  stepWalked(): void {
    this.walked++;
    if (this.walked >= TUTORIAL_WALK_TILES) this.complete('walk');
  }

  /** Marks a card done, by its condition or its Skip button. */
  complete(step: TutorialStep): void {
    if (this.done[step]) return;
    this.write({ ...this.done, [step]: true });
  }

  /** "Show tutorial again" (Req 58.12): every card shows again from the first. */
  reset(): void {
    this.walked = 0;
    if (TUTORIAL_STEPS.every((s) => !this.done[s])) return;
    this.write(NONE_DONE);
  }

  private write(next: TutorialDone): void {
    this.done = next;
    try {
      this.storage?.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // The session keeps the state.
    }
    for (const listener of [...this.listeners]) listener();
  }
}

function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The application-wide tutorial. */
export const tutorial = new TutorialStore(browserStorage());
