import officeMap from '../../../assets/maps/hollowmere-office.json?raw';
import { isWalkable, parseMapFile, type GameMap } from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import {
  attachFortunes,
  FORTUNE_IMAGE_PATH,
  FORTUNE_OBJECT_ID,
  FortuneDeck,
  FORTUNES,
  fortuneLetterText,
  fortuneObject,
  fortuneTile,
  withFortune,
} from './fortune';

const office = (() => {
  const parsed = parseMapFile(officeMap, 'hollowmere-office.json');
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
})();

/** A seeded generator, so shuffles are repeatable. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe('fortunes (Req 61.2)', () => {
  it('has 20 short, distinct fortunes', () => {
    expect(FORTUNES).toHaveLength(20);
    expect(new Set(FORTUNES).size).toBe(20);
    for (const f of FORTUNES) expect(f.length).toBeLessThanOrEqual(60);
  });

  it('never repeats a fortune until all 20 have been shown', () => {
    const deck = new FortuneDeck(seeded(7));
    const first = Array.from({ length: 20 }, () => deck.draw());
    expect(new Set(first).size).toBe(20);
    const second = Array.from({ length: 20 }, () => deck.draw());
    expect(new Set(second).size).toBe(20);
    // A new round never starts with the fortune that ended the last one.
    expect(second[0]).not.toBe(first[19]);
  });

  it('shows the fortune as a letter and closes the object at once', () => {
    const bus = createEventBus<ClientEvents>();
    const notices: string[] = [];
    const closed: string[] = [];
    bus.on('world:notice', (e) => notices.push(e.message));
    bus.on('interact:close', (e) => closed.push(e.objectId));
    const off = attachFortunes(bus, new FortuneDeck(() => 0));
    bus.emit('interact:open', { objectId: FORTUNE_OBJECT_ID, type: 'fortune', properties: {} });
    bus.emit('interact:open', { objectId: 'shelf', type: 'bookshelf', properties: {} });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/^🔮 The crystal ball says: /);
    expect(FORTUNES.map(fortuneLetterText)).toContain(notices[0]);
    expect(closed).toEqual([FORTUNE_OBJECT_ID]);
    off();
  });
});

describe('the crystal ball (Req 61.1)', () => {
  it('sits on the Séance meeting table, next to a walkable Tile', () => {
    const tile = fortuneTile(office)!;
    expect(tile).not.toBeNull();
    const area = office.areas.find((a) => a.name === 'Séance Conference Room')!;
    expect(tile.col).toBeGreaterThanOrEqual(area.col);
    expect(tile.col).toBeLessThan(area.col + area.w);
    expect(tile.row).toBeGreaterThanOrEqual(area.row);
    expect(tile.row).toBeLessThan(area.row + area.h);
    expect(isWalkable(office, tile)).toBe(false);
    const neighbors = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ].map(([dc, dr]) => ({ col: tile.col + dc!, row: tile.row + dr! }));
    expect(neighbors.some((n) => isWalkable(office, n))).toBe(true);
    expect(fortuneTile(office)).toEqual(tile);
  });

  it('joins the Interactive_Objects once, as a fortune object with a reused image', () => {
    const all = withFortune(office);
    expect(all).toHaveLength(office.objects.length + 1);
    expect(all.at(-1)).toMatchObject({ id: FORTUNE_OBJECT_ID, type: 'fortune', w: 1, h: 1 });
    const mapWithBall: GameMap = {
      ...office,
      objects: [...office.objects, fortuneObject(office)!],
    };
    expect(withFortune(mapWithBall)).toHaveLength(mapWithBall.objects.length);
    expect(FORTUNE_IMAGE_PATH).toBe('tiles/objects/cauldron-coffee-pot.png');
  });

  it('is left out of a Map without the Séance Conference Room', () => {
    const bare: GameMap = { ...office, areas: [] };
    expect(fortuneObject(bare)).toBeNull();
    expect(withFortune(bare)).toHaveLength(office.objects.length);
  });
});
