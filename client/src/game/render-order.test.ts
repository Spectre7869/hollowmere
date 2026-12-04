import { describe, expect, it } from 'vitest';
import { renderOrder } from './render-order';

const ids = (list: { id: string }[]) => list.map((a) => a.id);

describe('renderOrder', () => {
  it('draws greater y in front', () => {
    const order = renderOrder([
      { id: 'a', x: 0, y: 64 },
      { id: 'b', x: 0, y: 32 },
    ]);
    expect(ids(order)).toEqual(['b', 'a']);
  });

  it('breaks y ties by x, then by User id', () => {
    const order = renderOrder([
      { id: 'c', x: 32, y: 32 },
      { id: 'b', x: 64, y: 32 },
      { id: 'a', x: 32, y: 32 },
    ]);
    expect(ids(order)).toEqual(['a', 'c', 'b']);
  });

  it('gives the same order whatever the input order, and does not mutate the input', () => {
    const avatars = [
      { id: 'z', x: 5, y: 5 },
      { id: 'y', x: 5, y: 5 },
      { id: 'x', x: 1, y: 9 },
    ];
    const copy = [...avatars];
    expect(ids(renderOrder(avatars))).toEqual(ids(renderOrder([...avatars].reverse())));
    expect(ids(renderOrder(avatars))).toEqual(['y', 'z', 'x']);
    expect(avatars).toEqual(copy);
  });

  it('compares User ids by code unit, not locale', () => {
    const order = renderOrder([
      { id: 'b', x: 0, y: 0 },
      { id: 'B', x: 0, y: 0 },
    ]);
    expect(ids(order)).toEqual(['B', 'b']);
  });

  it('returns an empty array for no Avatars', () => {
    expect(renderOrder([])).toEqual([]);
  });
});
