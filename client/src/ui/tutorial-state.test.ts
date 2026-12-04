import { describe, expect, it } from 'vitest';
import {
  cardText,
  currentCard,
  loadTutorialDone,
  PEOPLE_CARD_TEXT,
  TALK_CARD_TEXT,
  TUTORIAL_STORAGE_KEY,
  TutorialStore,
  walkCardText,
} from './tutorial-state';

const mem = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  };
};

describe('tutorial cards (Req 58.11)', () => {
  it('words the walk card for the Joystick, tap to move, or the keyboard', () => {
    expect(walkCardText(true, true)).toBe('Touch and drag anywhere to walk');
    expect(walkCardText(false, true)).toBe('Tap the floor to walk');
    expect(walkCardText(false, false)).toBe('Walk with WASD or arrow keys');
    expect(cardText('people', false, false)).toBe(PEOPLE_CARD_TEXT);
    expect(PEOPLE_CARD_TEXT).toBe("Tap People to see who's here");
    expect(cardText('talk', false, false)).toBe(TALK_CARD_TEXT);
    expect(TALK_CARD_TEXT).toBe('Walk up to someone to talk, walk away to end the call');
  });

  it('shows the first card not done, then nothing', () => {
    expect(currentCard({ walk: false, people: false, talk: false })).toBe('walk');
    expect(currentCard({ walk: true, people: false, talk: false })).toBe('people');
    expect(currentCard({ walk: true, people: true, talk: false })).toBe('talk');
    expect(currentCard({ walk: false, people: true, talk: true })).toBe('walk');
    expect(currentCard({ walk: true, people: true, talk: true })).toBeNull();
  });

  it('completes the walk card after 3 Tiles and saves it', () => {
    const storage = mem();
    const store = new TutorialStore(storage);
    store.stepWalked();
    store.stepWalked();
    expect(store.getSnapshot().walk).toBe(false);
    store.stepWalked();
    expect(store.getSnapshot().walk).toBe(true);
    expect(JSON.parse(storage.data[TUTORIAL_STORAGE_KEY]!)).toEqual({
      walk: true,
      people: false,
      talk: false,
    });
  });

  it('counts a later card while an earlier one shows, and Skip marks a card done', () => {
    const store = new TutorialStore(mem());
    store.complete('people');
    expect(currentCard(store.getSnapshot())).toBe('walk');
    store.complete('walk');
    expect(currentCard(store.getSnapshot())).toBe('talk');
  });

  it('restores saved states and treats bad storage as nothing done', () => {
    const saved = mem({ [TUTORIAL_STORAGE_KEY]: '{"walk":true,"people":true}' });
    expect(new TutorialStore(saved).getSnapshot()).toEqual({
      walk: true,
      people: true,
      talk: false,
    });
    expect(loadTutorialDone(mem({ [TUTORIAL_STORAGE_KEY]: 'not json' }))).toEqual({
      walk: false,
      people: false,
      talk: false,
    });
  });

  it('resets every card for "Show tutorial again", notifying once', () => {
    const storage = mem();
    const store = new TutorialStore(storage);
    store.complete('walk');
    store.complete('talk');
    let calls = 0;
    store.subscribe(() => calls++);
    store.reset();
    expect(calls).toBe(1);
    expect(currentCard(store.getSnapshot())).toBe('walk');
    store.reset();
    expect(calls).toBe(1);
    // The walk count starts over too.
    store.stepWalked();
    store.stepWalked();
    expect(store.getSnapshot().walk).toBe(false);
  });
});
