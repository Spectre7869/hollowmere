import officeMapText from '../../../assets/maps/hollowmere-office.json?raw';
import tileIndexText from '../../../assets/maps/tile-index.json?raw';
import { LAYER_NAMES, parseMapFile, type GameMap } from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import { createAssetLoader } from '../assets/asset-loader';
import {
  drawableTiles,
  drawDepth,
  EMPTY_CELL,
  layerGrid,
  loadWorldData,
  mapPixelSize,
  OFFICE_MAP_PATH,
  parseTileIndex,
  TILE_INDEX_PATH,
  WORLD_DRAW_ORDER,
} from './world-data';

const ASSET_TEXT: Record<string, string> = {
  [OFFICE_MAP_PATH]: officeMapText,
  [TILE_INDEX_PATH]: tileIndexText,
};
const readAsset = (p: string): string => ASSET_TEXT[p] ?? '';

function tinyMap(): GameMap {
  // 3×2 Map; walls layer holds a drawable id (6), the undrawable collision id (25), and 0.
  const blank = [0, 0, 0, 0, 0, 0];
  return {
    width: 3,
    height: 2,
    tileSize: 32,
    layers: {
      floor: [1, 1, 1, 2, 2, 2],
      walls: [6, 25, 0, 0, 6, 0],
      objects: blank,
      aboveAvatar: blank,
      effects: blank,
    },
    objects: [],
    areas: [],
  };
}

describe('WORLD_DRAW_ORDER', () => {
  it('draws floor, walls, objects, Avatars, above-avatar, then effects (Req 6.1)', () => {
    expect(WORLD_DRAW_ORDER).toEqual([
      'floor',
      'walls',
      'objects',
      'avatars',
      'aboveAvatar',
      'effects',
    ]);
    expect(drawDepth('avatars')).toBeGreaterThan(drawDepth('objects'));
    expect(drawDepth('aboveAvatar')).toBeGreaterThan(drawDepth('avatars'));
    expect(drawDepth('effects')).toBeGreaterThan(drawDepth('aboveAvatar'));
  });

  it('includes every Map tile layer', () => {
    for (const name of LAYER_NAMES) expect(WORLD_DRAW_ORDER).toContain(name);
  });
});

describe('parseTileIndex', () => {
  it('parses the repository tile index and keeps collision undrawable', () => {
    const result = parseTileIndex(readAsset(TILE_INDEX_PATH));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const collision = result.value.tiles.find((t) => t.name === 'collision');
    expect(collision?.image).toBeNull();
    expect(drawableTiles(result.value).some((t) => t.name === 'collision')).toBe(false);
  });

  it('rejects a tile size other than 32', () => {
    expect(parseTileIndex('{"tileSize":16,"tiles":[]}')).toMatchObject({
      ok: false,
      error: { field: 'tileSize' },
    });
  });

  it('rejects duplicate ids and bad JSON', () => {
    const dup = JSON.stringify({
      tileSize: 32,
      tiles: [
        { id: 1, name: 'a', image: null },
        { id: 1, name: 'b', image: null },
      ],
    });
    expect(parseTileIndex(dup).ok).toBe(false);
    expect(parseTileIndex('{').ok).toBe(false);
  });

  it('parses the repository objects table with parts on known tiles (Req 29.15)', () => {
    const result = parseTileIndex(readAsset(TILE_INDEX_PATH));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const names = new Set(result.value.tiles.map((t) => t.name));
    const desk = result.value.objects.find((o) => o.object === 'desk');
    expect(desk?.parts).toEqual([
      { tile: 'desk-left', dx: 0, dy: 0, layer: 'objects' },
      { tile: 'desk-right', dx: 1, dy: 0, layer: 'objects' },
    ]);
    for (const o of result.value.objects)
      for (const p of o.parts) expect(names.has(p.tile)).toBe(true);
    // The rug lies on the floor layer, under the furniture on the objects layer.
    // It is a 3×3 stretch template, and the front desk is a 3×1 one.
    const rug = result.value.objects.find((o) => o.object === 'rug');
    expect(rug?.parts.length).toBe(9);
    expect(rug?.repeat).toBe('xy');
    expect(rug?.parts.every((p) => p.layer === 'floor')).toBe(true);
    const counter = result.value.objects.find((o) => o.object === 'reception-counter');
    expect(counter?.repeat).toBe('x');
    expect(counter?.parts.map((p) => p.tile)).toEqual([
      'reception-counter-left',
      'reception-counter-mid',
      'reception-counter-right',
    ]);
  });

  it('accepts a stretch template and rejects a bad repeat or an incomplete template', () => {
    const tiles = ['l', 'm', 'r'].map((n, i) => ({
      id: i + 1,
      name: `counter-${n}`,
      image: `tiles/objects/counter-${n}.png`,
    }));
    const parts = tiles.map((t, dx) => ({ tile: t.name, dx, dy: 0, layer: 'objects' }));
    const parse = (objects: unknown) =>
      parseTileIndex(JSON.stringify({ tileSize: 32, tiles, objects }));
    const good = [{ object: 'counter', parts, repeat: 'x' }];
    expect(parse(good)).toMatchObject({ ok: true, value: { objects: good } });
    for (const objects of [
      [{ object: 'counter', parts, repeat: 'y' }],
      [{ object: 'counter', parts, repeat: 'xy' }], // only 1 row
      [{ object: 'counter', parts: parts.slice(0, 2), repeat: 'x' }], // only 2 columns
    ]) {
      expect(parse(objects)).toMatchObject({ ok: false, error: { field: 'objects' } });
    }
  });

  it('accepts floor, objects, and aboveAvatar parts', () => {
    const tiles = [
      { id: 1, name: 'rug-tl', image: 'tiles/floor/rug-tl.png' },
      { id: 2, name: 'monstera-top', image: 'tiles/above/monstera-top.png' },
      { id: 3, name: 'monstera-bottom', image: 'tiles/objects/monstera-bottom.png' },
    ];
    const objects = [
      { object: 'rug', parts: [{ tile: 'rug-tl', dx: 0, dy: 0, layer: 'floor' }] },
      {
        object: 'monstera',
        parts: [
          { tile: 'monstera-top', dx: 0, dy: 0, layer: 'aboveAvatar' },
          { tile: 'monstera-bottom', dx: 0, dy: 1, layer: 'objects' },
        ],
      },
    ];
    const result = parseTileIndex(JSON.stringify({ tileSize: 32, tiles, objects }));
    expect(result).toMatchObject({ ok: true, value: { objects } });
  });

  it('treats a missing objects table as empty', () => {
    const result = parseTileIndex('{"tileSize":32,"tiles":[]}');
    expect(result).toMatchObject({ ok: true, value: { objects: [] } });
  });

  it('rejects a malformed objects table', () => {
    const tiles = [{ id: 1, name: 'desk-left', image: 'tiles/objects/desk-left.png' }];
    const part = { tile: 'desk-left', dx: 0, dy: 0, layer: 'objects' };
    const bad: unknown[] = [
      {},
      [{ object: '', parts: [part] }],
      [{ object: 'desk', parts: [] }],
      [{ object: 'desk', parts: [{ ...part, tile: 'desk-right' }] }],
      [{ object: 'desk', parts: [{ ...part, dx: -1 }] }],
      [{ object: 'desk', parts: [{ ...part, dy: 0.5 }] }],
      [{ object: 'desk', parts: [{ ...part, layer: 'walls' }] }],
      [{ object: 'desk', parts: [{ ...part, layer: 'effects' }] }],
      [
        { object: 'desk', parts: [part] },
        { object: 'desk', parts: [part] },
      ],
    ];
    for (const objects of bad) {
      expect(parseTileIndex(JSON.stringify({ tileSize: 32, tiles, objects }))).toMatchObject({
        ok: false,
        error: { field: 'objects' },
      });
    }
  });
});

describe('layerGrid', () => {
  it('returns rows of drawable ids and EMPTY_CELL for 0 and undrawable ids', () => {
    const drawable = new Set([1, 2, 6]);
    expect(layerGrid(tinyMap(), 'walls', drawable)).toEqual([
      [6, EMPTY_CELL, EMPTY_CELL],
      [EMPTY_CELL, 6, EMPTY_CELL],
    ]);
    expect(layerGrid(tinyMap(), 'floor', drawable)).toEqual([
      [1, 1, 1],
      [2, 2, 2],
    ]);
  });
});

describe('mapPixelSize', () => {
  it('uses 32×32 Tiles (Req 6.9)', () => {
    expect(mapPixelSize(tinyMap())).toEqual({ width: 96, height: 64 });
  });
});

describe('loadWorldData', () => {
  it('loads and parses the office Map_File and tile index through the asset loader', async () => {
    const origin = 'https://hollowmere.example';
    const files: Record<string, string> = {
      [`${origin}/assets/${OFFICE_MAP_PATH}`]: readAsset(OFFICE_MAP_PATH),
      [`${origin}/assets/${TILE_INDEX_PATH}`]: readAsset(TILE_INDEX_PATH),
    };
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const body = files[String(input)];
      return body === undefined ? new Response('missing', { status: 404 }) : new Response(body);
    }) as typeof fetch;
    const result = await loadWorldData(createAssetLoader({ origin, fetch: fetchImpl }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const expected = parseMapFile(readAsset(OFFICE_MAP_PATH), OFFICE_MAP_PATH);
    expect(expected.ok && result.value.map).toEqual(expected.ok && expected.value);
    // Every nonzero id used by the Map is listed in the tile index.
    const known = new Set(result.value.tiles.tiles.map((t) => t.id));
    for (const name of LAYER_NAMES) {
      for (const id of result.value.map.layers[name])
        if (id !== 0) expect(known.has(id)).toBe(true);
    }
  });

  it('returns an error Result when the Map_File cannot be fetched', async () => {
    const fetchImpl = (async () => new Response('missing', { status: 404 })) as typeof fetch;
    const result = await loadWorldData(
      createAssetLoader({ origin: 'https://h.example', fetch: fetchImpl }),
    );
    expect(result).toMatchObject({ ok: false, error: { field: 'http' } });
  });
});
