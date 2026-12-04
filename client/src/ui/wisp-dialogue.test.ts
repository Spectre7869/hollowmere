import { describe, expect, it } from 'vitest';
import type { CandyHuntSnapshot } from '../candy/candy-hunt';
import { FortuneDeck } from '../game/fortune';
import {
  BYE_LINE,
  candyTip,
  TOUR_END,
  TOUR_PAGES,
  tourStep,
  WISP_JOKES,
  WISP_OPTION_LABELS,
  wispGreeting,
  wispOptions,
} from './wisp-dialogue';

const hunt = (found: string[]): CandyHuntSnapshot => ({
  spots: [
    { areaName: 'Lobby', tile: { col: 1, row: 1 } },
    { areaName: 'Game Room', tile: { col: 5, row: 5 } },
  ],
  found: new Set(found),
  bonus: 0,
});

describe("Wisp's dialogue (Req 63.3, 63.4)", () => {
  it('greets a first-time visitor and welcomes back a returning one by name', () => {
    expect(wispGreeting('Ada', false)).toBe(
      'Boo! Welcome to Hollowmere, Ada. I run the front desk. How can I help?',
    );
    expect(wispGreeting('Ada', true)).toBe('Welcome back, Ada! How can I help?');
    expect(wispGreeting('  ', true)).toBe('Welcome back, friend! How can I help?');
  });

  it('offers "Restart the tutorial" on later visits only', () => {
    expect(wispOptions(false).map((o) => WISP_OPTION_LABELS[o])).toEqual([
      'Give me the tour',
      "Who's here?",
      'Any candy tips?',
      'Tell me a joke',
      'Bye',
    ]);
    expect(wispOptions(true)).toContain('tutorial');
    expect(wispOptions(true).at(-1)).toBe('bye');
  });

  it('gives a 4-page tour with Next and Back, ending with the goodbye line', () => {
    expect(TOUR_PAGES).toHaveLength(4);
    expect(TOUR_PAGES[0]).toMatch(/Walk up to someone to talk/);
    expect(TOUR_PAGES[1]).toMatch(/private room/);
    expect(TOUR_PAGES[2]).toMatch(/press X/);
    expect(TOUR_PAGES[3]).toMatch(/9 candies[\s\S]*Trick or Treat/);
    expect(TOUR_END).toBe("That's all! Have a spooky day.");
    expect(tourStep(0, 'next')).toBe(1);
    expect(tourStep(2, 'back')).toBe(1);
    expect(tourStep(0, 'back')).toBeNull();
    expect(tourStep(3, 'next')).toBeNull();
  });

  it('names an Area with a hidden candy, or praises a finished hunt', () => {
    expect(candyTip(hunt([]))).toBe('I heard one is hiding in the Lobby...');
    expect(candyTip(hunt(['Lobby']))).toBe('I heard one is hiding in the Game Room...');
    expect(candyTip(hunt(['Lobby', 'Game Room']))).toBe('You found them all! Impressive.');
  });

  it('tells 12 jokes with no repeats until all are told', () => {
    expect(WISP_JOKES).toHaveLength(12);
    expect(new Set(WISP_JOKES).size).toBe(12);
    const deck = new FortuneDeck(Math.random, WISP_JOKES);
    const told = Array.from({ length: 12 }, () => deck.draw());
    expect(new Set(told).size).toBe(12);
  });

  it('says goodbye', () => {
    expect(BYE_LINE).toBe("Don't be a stranger. Well, stranger than me.");
  });
});
