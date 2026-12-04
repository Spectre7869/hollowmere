import { describe, expect, it } from 'vitest';
import type { MapObject } from '@hollowmere/shared';
import { tapWalks, type TapInput } from './tap-move';

const desk: MapObject = { id: 'b', type: 'bookshelf', col: 5, row: 5, w: 2, h: 1, props: {} };
const input = (over: Partial<TapInput>): TapInput => ({
  touchOnly: true,
  mode: 'joystick',
  wasTouch: true,
  tile: { col: 1, row: 1 },
  objects: [desk],
  avatarTiles: [{ col: 9, row: 9 }],
  ...over,
});

describe('tapping the World (Req 62.1)', () => {
  it('does not walk on a finger tap on the floor in Joystick mode', () => {
    expect(tapWalks(input({}))).toBe(false);
  });

  it('still walks onto an Interactive_Object or an Avatar in Joystick mode', () => {
    expect(tapWalks(input({ tile: { col: 6, row: 5 } }))).toBe(true);
    expect(tapWalks(input({ tile: { col: 9, row: 9 } }))).toBe(true);
    expect(tapWalks(input({ tile: { col: 7, row: 5 } }))).toBe(false);
  });

  it('walks on every tap in Tap to move mode, with a mouse or pen, and on laptops', () => {
    expect(tapWalks(input({ mode: 'tap' }))).toBe(true);
    expect(tapWalks(input({ wasTouch: false }))).toBe(true);
    expect(tapWalks(input({ touchOnly: false }))).toBe(true);
  });
});
