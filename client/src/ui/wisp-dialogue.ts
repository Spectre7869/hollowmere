/**
 * Wisp's dialogue (Req 63.3, 63.4). Pure: her lines, the menu, the 4 tour pages, candy
 * tips, and the 12 jokes. `ui/WispPanel.tsx` draws it.
 */
import type { CandyHuntSnapshot } from '../candy/candy-hunt';

export const WISP_TITLE = 'Wisp';

/** The name Wisp uses when the local User has none yet. */
const FRIEND = 'friend';
const named = (name: string): string => (name.trim() === '' ? FRIEND : name.trim());

/** Her greeting: the first talk, or a later one (Req 63.3). */
export function wispGreeting(name: string, visited: boolean): string {
  return visited
    ? `Welcome back, ${named(name)}! How can I help?`
    : `Boo! Welcome to Hollowmere, ${named(name)}. I run the front desk. How can I help?`;
}

export type WispOption = 'tour' | 'people' | 'candy' | 'joke' | 'tutorial' | 'bye';

export const WISP_OPTION_LABELS: Readonly<Record<WispOption, string>> = {
  tour: 'Give me the tour',
  people: "Who's here?",
  candy: 'Any candy tips?',
  joke: 'Tell me a joke',
  tutorial: 'Restart the tutorial',
  bye: 'Bye',
};

/** The menu; "Restart the tutorial" only on later talks (Req 63.4). */
export function wispOptions(visited: boolean): WispOption[] {
  return visited
    ? ['tour', 'people', 'candy', 'joke', 'tutorial', 'bye']
    : ['tour', 'people', 'candy', 'joke', 'bye'];
}

/** The tour (Req 63.4): four pages, the last ending with the goodbye line. */
export const TOUR_PAGES: readonly string[] = [
  'Walk up to someone to talk. Their voice and video come in as you get close, and the call ends when you walk away.',
  'The office goes dark when you step into a private room. In there, only the people inside the room can hear you.',
  'Things that glow can be used. Walk up to one and press X, or tap the "Press X" hint.',
  'Find the 9 candies hidden around the office, and knock on a private room to play Trick or Treat.',
];
export const TOUR_END = "That's all! Have a spooky day.";

/** A candy tip (Req 63.4): an Area whose candy is still hidden, or praise when none is. */
export function candyTip(hunt: CandyHuntSnapshot): string {
  const hidden = hunt.spots.find((s) => !hunt.found.has(s.areaName));
  return hidden === undefined
    ? 'You found them all! Impressive.'
    : `I heard one is hiding in the ${hidden.areaName}...`;
}

/** Twelve short, friendly ghost and office jokes (Req 63.4). */
export const WISP_JOKES: readonly string[] = Object.freeze([
  'Why did the ghost join the meeting? For the boos and the brews.',
  "What's a ghost's favorite app? Spook-tify.",
  'Why are ghosts bad liars? You can see right through them.',
  'What do ghosts put in their coffee? Scream and sugar.',
  'Why did the skeleton skip the party? He had no body to go with.',
  "What's a ghost's favorite office supply? Boo-tack.",
  'Why did the vampire take a sick day? He was feeling drained.',
  'How do ghosts send mail? Through the ghost office.',
  'What do you call a ghost in the server room? A cache phantom.',
  'Why do ghosts love elevators? They lift their spirits.',
  'What kind of meetings do ghosts like? Ones that could have been an e-mail.',
  "Why don't mummies take vacations? They're afraid to unwind.",
]);

export const BYE_LINE = "Don't be a stranger. Well, stranger than me.";
export const TUTORIAL_RESET_LINE = 'Done! The tutorial cards will show again.';
export const PEOPLE_LINE = "Here's everyone in the office right now.";

/** What the panel shows: Wisp's line with the menu, or a tour page. */
export type WispView = { screen: 'menu'; line: string } | { screen: 'tour'; page: number };

export const TOUR_LENGTH = TOUR_PAGES.length;

/** The tour page after `page` pressed Next or Back; null leaves the tour for the menu. */
export function tourStep(page: number, action: 'next' | 'back'): number | null {
  const next = action === 'next' ? page + 1 : page - 1;
  return next < 0 || next >= TOUR_LENGTH ? null : next;
}
