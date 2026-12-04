import { describe, expect, it } from 'vitest';
import type { MapObject } from '@hollowmere/shared';
import { hintPlacement, interactionTile, interactKeyAction, isInteractKey } from './interaction';

const shelf: MapObject = {
  id: 'shelf',
  type: 'bookshelf',
  col: 2,
  row: 3,
  w: 2,
  h: 1,
  props: { url: 'https://example.com' },
};

const idle = { textFocused: false, openObjectId: null, chosen: shelf };

describe('isInteractKey', () => {
  it('matches x, X, and the physical KeyX', () => {
    expect(isInteractKey({ key: 'x' })).toBe(true);
    expect(isInteractKey({ key: 'X' })).toBe(true);
    expect(isInteractKey({ key: 'ч', code: 'KeyX' })).toBe(true);
    expect(isInteractKey({ key: 'z', code: 'KeyZ' })).toBe(false);
  });
});

describe('interactKeyAction', () => {
  it('opens the chosen object on X', () => {
    expect(interactKeyAction({ key: 'x' }, idle)).toEqual({ type: 'open', object: shelf });
  });

  it('ignores X with no hint shown', () => {
    expect(interactKeyAction({ key: 'x' }, { ...idle, chosen: null })).toBeNull();
  });

  it('ignores X while a text field has focus (Req 23.6)', () => {
    expect(interactKeyAction({ key: 'x' }, { ...idle, textFocused: true })).toBeNull();
  });

  it('opens no second panel while one is open (Req 23.7)', () => {
    expect(interactKeyAction({ key: 'x' }, { ...idle, openObjectId: 'board' })).toBeNull();
  });

  it('ignores modified X', () => {
    expect(interactKeyAction({ key: 'x', ctrlKey: true }, idle)).toBeNull();
    expect(interactKeyAction({ key: 'x', metaKey: true }, idle)).toBeNull();
  });

  it('closes the open panel on Escape, even from a text field (Req 23.5)', () => {
    expect(
      interactKeyAction({ key: 'Escape' }, { ...idle, openObjectId: 'board', textFocused: true }),
    ).toEqual({ type: 'close', objectId: 'board' });
    expect(interactKeyAction({ key: 'Escape' }, idle)).toBeNull();
  });
});

describe('interactionTile', () => {
  it('uses the Tile nearest the drawn position', () => {
    expect(interactionTile(4, 7)).toEqual({ col: 4, row: 7 });
    expect(interactionTile(4.4, 7)).toEqual({ col: 4, row: 7 });
    expect(interactionTile(4.5, 7)).toEqual({ col: 5, row: 7 });
    expect(interactionTile(4, 6.6)).toEqual({ col: 4, row: 7 });
  });
});

describe('hintPlacement', () => {
  it('centers the hint above the object', () => {
    // Object spans x 64–128; a 30 × 10 hint centers at x 96.
    expect(hintPlacement(shelf, 30, 10, 32, 640)).toEqual({ x: 81, y: 96 - 3 - 10 });
  });

  it('moves below the object at the top edge and stays inside the Map', () => {
    const top: MapObject = { ...shelf, col: 0, row: 0, w: 1 };
    expect(hintPlacement(top, 40, 10, 32, 640)).toEqual({ x: 0, y: 35 });
    const right: MapObject = { ...shelf, col: 19, w: 1 };
    expect(hintPlacement(right, 40, 10, 32, 640).x).toBe(600);
  });
});
