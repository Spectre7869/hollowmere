import officeMap from '../../../assets/maps/hollowmere-office.json?raw';
import tileIndex from '../../../assets/maps/tile-index.json?raw';
import partCatalog from '../../../assets/characters/part-catalog.json?raw';
import {
  isValidAvatarConfig,
  isWalkable,
  parseMapFile,
  parsePartCatalog,
  type GameMap,
} from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import {
  WISP_ID,
  WISP_LOOK,
  WISP_NAME_PLATE,
  wispBubbleBob,
  WispStore,
  WISP_STORAGE_KEY,
  wispObject,
  wispTile,
} from './wisp';

const office = (() => {
  const parsed = parseMapFile(officeMap, 'hollowmere-office.json');
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
})();
const names = new Map(
  (JSON.parse(tileIndex) as { tiles: { id: number; name: string }[] }).tiles.map((t) => [
    t.id,
    t.name,
  ]),
);
const tileName = (id: number) => names.get(id) ?? null;

describe('Wisp in the Lobby (Req 63.1)', () => {
  it('stands on a walkable Lobby Tile next to the reception counter', () => {
    const tile = wispTile(office, tileName)!;
    expect(tile).not.toBeNull();
    expect(isWalkable(office, tile)).toBe(true);
    const lobby = office.areas.find((a) => a.name === 'Lobby')!;
    expect(tile.col).toBeGreaterThanOrEqual(lobby.col - 1);
    expect(tile.col).toBeLessThanOrEqual(lobby.col + lobby.w);
    const touchesDesk = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ].some(([dc, dr]) => {
      const id = office.layers.objects[(tile.row + dr!) * office.width + tile.col + dc!] ?? 0;
      return tileName(id)?.startsWith('reception-counter') === true;
    });
    expect(touchesDesk).toBe(true);
    expect(wispTile(office, tileName)).toEqual(tile);
    // In front of the desk, on the Lobby's side, where visitors can reach her.
    expect(tile).toEqual({ col: 29, row: 18 });
  });

  it('falls back to the Lobby center without a counter, and needs a Lobby', () => {
    const tile = wispTile(office, () => null)!;
    expect(isWalkable(office, tile)).toBe(true);
    const bare: GameMap = { ...office, areas: [] };
    expect(wispTile(bare, tileName)).toBeNull();
  });

  it('is an Interactive_Object with a gold name plate and a valid ghost look', () => {
    expect(wispObject({ col: 3, row: 4 })).toEqual({
      id: WISP_ID,
      type: 'wisp',
      col: 3,
      row: 4,
      w: 1,
      h: 1,
      props: {},
    });
    expect(WISP_NAME_PLATE).toBe('Wisp · Hollowmere Front Desk');
    expect(WISP_LOOK.body).toBe('bedsheet');
    const catalog = parsePartCatalog(JSON.parse(partCatalog));
    if (!catalog.ok) throw new Error(catalog.error.message);
    expect(isValidAvatarConfig(WISP_LOOK, catalog.value)).toBe(true);
  });

  it('floats the bubble gently, and holds it still in Lights_On_Mode', () => {
    expect(wispBubbleBob(0, false)).toBe(-1);
    expect(wispBubbleBob(800, false)).toBe(0);
    for (const t of [0, 300, 800]) expect(wispBubbleBob(t, true)).toBe(0);
  });
});

describe('Wisp memory (Req 63.2, 63.3)', () => {
  it('remembers the first talk in localStorage', () => {
    const data: Record<string, string> = {};
    const storage = {
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => void (data[k] = v),
    };
    const store = new WispStore(storage);
    expect(store.getSnapshot()).toBe(false);
    let calls = 0;
    store.subscribe(() => calls++);
    store.markVisited();
    store.markVisited();
    expect(calls).toBe(1);
    expect(JSON.parse(data[WISP_STORAGE_KEY]!)).toEqual({ visited: true });
    expect(new WispStore(storage).getSnapshot()).toBe(true);
    expect(new WispStore({ getItem: () => 'nope', setItem: () => {} }).getSnapshot()).toBe(false);
  });
});
