import { describe, expect, it } from 'vitest';
import { CANDY_BOB_MS, CANDY_IMAGE_PATH, candyOffset, CandyView } from './candy-view';
import type { CandyHuntSnapshot } from '../candy/candy-hunt';

const snapshot = (found: string[]): CandyHuntSnapshot => ({
  spots: [
    { areaName: 'Lobby', tile: { col: 3, row: 1 } },
    { areaName: 'Focus Room', tile: { col: 7, row: 1 } },
  ],
  found: new Set(found),
  bonus: 0,
});

function fakeSprites() {
  const made: { x: number; y: number; destroyed: boolean }[] = [];
  const create = () => {
    const s = { x: 0, y: 0, destroyed: false };
    made.push(s);
    return {
      setPosition: (x: number, y: number) => Object.assign(s, { x, y }),
      destroy: () => void (s.destroyed = true),
    };
  };
  return { made, create };
}

describe('CandyView (Req 59.2)', () => {
  it('reuses an existing generated image', () => {
    expect(CANDY_IMAGE_PATH).toBe('tiles/objects/jack-o-lantern.png');
  });

  it('draws the candies not yet found, centered on their Tiles at half size', () => {
    const { made, create } = fakeSprites();
    const view = new CandyView(create);
    view.sync(snapshot(['Focus Room']));
    expect(view.size).toBe(1);
    view.update(0, true);
    expect(made[0]).toMatchObject({ x: 3 * 32 + 8, y: 32 + 8 });
  });

  it('removes a candy once found', () => {
    const { made, create } = fakeSprites();
    const view = new CandyView(create);
    view.sync(snapshot([]));
    view.sync(snapshot(['Lobby']));
    expect(view.size).toBe(1);
    expect(made[0]!.destroyed).toBe(true);
  });

  it('bobs by 1 pixel, and not at all in Lights_On_Mode', () => {
    expect(candyOffset(0, false)).toBe(-1);
    expect(candyOffset(CANDY_BOB_MS / 2, false)).toBe(0);
    for (const t of [0, 100, CANDY_BOB_MS / 2, 5000]) expect(candyOffset(t, true)).toBe(0);
  });
});
