/**
 * The fortune crystal ball (Req 61.1, 61.2): one client-side Interactive_Object in the
 * Séance Conference Room, and a deck of 20 friendly fortunes dealt without repeats until
 * every fortune has been shown in the page session.
 */
import { inBounds, isWalkable, type GameMap, type MapObject, type Tile } from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';

export const FORTUNE_OBJECT_ID = 'seance-crystal-ball';
export const FORTUNE_AREA_NAME = 'Séance Conference Room';
/** An existing generated object image, reused (no new asset). */
export const FORTUNE_IMAGE_PATH = 'tiles/objects/cauldron-coffee-pot.png';
export const FORTUNE_TEXTURE_KEY = 'fortune-ball';

/** The fortunes (Req 61.2): short, friendly, office and Halloween. */
export const FORTUNES: readonly string[] = Object.freeze([
  'A pumpkin spice latte is in your near future.',
  'Your next meeting will end five minutes early.',
  'A friendly ghost will review your code kindly.',
  'The printer will work on the first try today.',
  'Someone in the Lounge has saved you a cookie.',
  'Your inbox will be lighter by Friday.',
  'A bat-tastic idea will come to you after lunch.',
  'The Wi-Fi spirits smile upon you today.',
  'You will find the missing semicolon.',
  'A coworker will laugh at your pun. Really.',
  'Your desk plant will thrive for another week.',
  'The coffee pot will be full when you get there.',
  'A black cat will cross your path and bring good luck.',
  'Your bug was only a typo all along.',
  'Treats await those who knock politely.',
  'A cobweb-free week lies ahead.',
  'Your next deploy will go smoothly.',
  'The cauldron foretells a long weekend.',
  'A mystery snack will appear in the Break Room.',
  'Your best idea yet is hiding in the Library.',
]);

/** The letter text for a fortune. */
export function fortuneLetterText(fortune: string): string {
  return `🔮 The crystal ball says: ${fortune}`;
}

/**
 * Deals fortunes in a shuffled order. No fortune repeats until all have been dealt; then a
 * new round is shuffled, and it never starts with the fortune that ended the last one.
 */
export class FortuneDeck {
  private queue: string[] = [];
  private last: string | null = null;

  constructor(
    private readonly random: () => number = Math.random,
    private readonly fortunes: readonly string[] = FORTUNES,
  ) {}

  draw(): string {
    if (this.queue.length === 0) this.queue = this.shuffle();
    const next = this.queue.shift() ?? '';
    this.last = next;
    return next;
  }

  private shuffle(): string[] {
    const out = [...this.fortunes];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(this.random() * (i + 1)));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    if (out.length > 1 && out[0] === this.last) [out[0], out[1]] = [out[1]!, out[0]!];
    return out;
  }
}

const NEIGHBORS: readonly Tile[] = [
  { col: 0, row: -1 },
  { col: 1, row: 0 },
  { col: 0, row: 1 },
  { col: -1, row: 0 },
];

/**
 * The ball's Tile (Req 61.1): the non-walkable Tile in the Séance Conference Room nearest its
 * center with a walkable 4-directional neighbor, so it sits on the table within reach. Ties
 * go to the lower row, then the lower column. Null when the Map has no such Tile.
 */
export function fortuneTile(map: GameMap): Tile | null {
  const area = map.areas.find((a) => a.name === FORTUNE_AREA_NAME);
  if (area === undefined) return null;
  const cx = area.col + (area.w - 1) / 2;
  const cy = area.row + (area.h - 1) / 2;
  let best: { tile: Tile; d: number } | null = null;
  for (let row = area.row; row < area.row + area.h; row++) {
    for (let col = area.col; col < area.col + area.w; col++) {
      const tile = { col, row };
      if (!inBounds(map, tile) || isWalkable(map, tile)) continue;
      const reachable = NEIGHBORS.some((d) => {
        const n = { col: col + d.col, row: row + d.row };
        return inBounds(map, n) && isWalkable(map, n);
      });
      if (!reachable) continue;
      const d = (col - cx) ** 2 + (row - cy) ** 2;
      if (best === null || d < best.d) best = { tile, d };
    }
  }
  return best?.tile ?? null;
}

/** The ball as an Interactive_Object, or null when the Map has no place for it. */
export function fortuneObject(map: GameMap): MapObject | null {
  const tile = fortuneTile(map);
  if (tile === null) return null;
  return {
    id: FORTUNE_OBJECT_ID,
    type: 'fortune',
    col: tile.col,
    row: tile.row,
    w: 1,
    h: 1,
    props: {},
  };
}

/** The Map's Interactive_Objects plus the client-side ball (unless the Map has one). */
export function withFortune(map: GameMap): MapObject[] {
  if (map.objects.some((o) => o.type === 'fortune')) return [...map.objects];
  const ball = fortuneObject(map);
  return ball === null ? [...map.objects] : [...map.objects, ball];
}

/**
 * Answers the use of a fortune object (Req 61.2): a letter with the next fortune, and the
 * object closes at once, since there is no panel to keep open. Returns the detach function.
 */
export function attachFortunes(
  bus: EventBus<ClientEvents>,
  deck: FortuneDeck = new FortuneDeck(),
): Unsubscribe {
  return bus.on('interact:open', ({ objectId, type }) => {
    if (type !== 'fortune') return;
    bus.emit('world:notice', { message: fortuneLetterText(deck.draw()) });
    bus.emit('interact:close', { objectId });
  });
}
