/**
 * Loading and preparing the data the World_Renderer draws: the Map_File (parsed with the
 * shared Map_Loader) and the tile index that maps tile ids to images. Pure apart from
 * `loadWorldData`, which fetches through the allowlisted AssetLoader.
 */
import {
  err,
  ok,
  parseMapFile,
  TILE_SIZE,
  type GameMap,
  type LayerName,
  type Result,
} from '@hollowmere/shared';
import type { AssetLoader } from '../assets/asset-loader';

/** Map_File and tile index for the Hollowmere Office Template, relative to `assets/`. */
export const OFFICE_MAP_PATH = 'maps/hollowmere-office.json';
export const TILE_INDEX_PATH = 'maps/tile-index.json';

/**
 * Back-to-front draw order (Req 6.1). The index of each entry is its Phaser depth, so
 * any above-avatar or effects pixel covers an Avatar it overlaps.
 */
export const WORLD_DRAW_ORDER = [
  'floor',
  'walls',
  'objects',
  'avatars',
  'aboveAvatar',
  'effects',
] as const;
export type WorldDrawLayer = (typeof WORLD_DRAW_ORDER)[number];

export function drawDepth(layer: WorldDrawLayer): number {
  return WORLD_DRAW_ORDER.indexOf(layer);
}

/** One tile id in the tile index. `image` is relative to `assets/`; null means not drawn. */
export interface TileIndexEntry {
  id: number;
  name: string;
  image: string | null;
}

/** Map layer a Multi_Tile_Object part is placed on; rugs are `floor` parts under furniture. */
export type TileObjectLayer = 'floor' | 'objects' | 'aboveAvatar';
const TILE_OBJECT_LAYERS: readonly TileObjectLayer[] = ['floor', 'objects', 'aboveAvatar'];

/** One part Tile of a Multi_Tile_Object (Req 29.15). */
export interface TileObjectPart {
  /** Tile name, `{object}-{part}`; always a name in the tile index. */
  tile: string;
  /** Column and row offset from the object's top-left cell, in Tiles. */
  dx: number;
  dy: number;
  layer: TileObjectLayer;
}

/**
 * How a variable-size Multi_Tile_Object stretches: its parts are a template 3
 * parts wide (and 3 tall for `'xy'`) whose middle column (and row) repeats.
 */
export type TileObjectRepeat = 'x' | 'xy';

/** A Multi_Tile_Object: furniture drawn as several 32×32 part Tiles. */
export interface TileObject {
  object: string;
  /** Fixed part offsets; for a `repeat` object, its stretch template. */
  parts: TileObjectPart[];
  repeat?: TileObjectRepeat;
}

export interface TileIndex {
  tileSize: typeof TILE_SIZE;
  tiles: TileIndexEntry[];
  /** Multi_Tile_Object part offsets; empty when the index has no `objects` table. */
  objects: TileObject[];
}

/** Grid cell value for "nothing to draw" (Phaser's empty tile index). */
export const EMPTY_CELL = -1;

/** Parses `tile-index.json`. Returns an error Result for malformed input. */
export function parseTileIndex(json: string): Result<TileIndex> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return err('tileIndex', 'Tile index is not valid JSON.');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return err('tileIndex', 'Tile index must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.tileSize !== TILE_SIZE) {
    return err('tileSize', `Tile index tileSize must be ${TILE_SIZE}.`);
  }
  if (!Array.isArray(obj.tiles)) return err('tiles', 'Tile index tiles must be an array.');

  const seen = new Set<number>();
  const tiles: TileIndexEntry[] = [];
  for (const [i, t] of obj.tiles.entries()) {
    if (typeof t !== 'object' || t === null)
      return err('tiles', `Tile entry ${i} must be an object.`);
    const { id, name, image } = t as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1) {
      return err('tiles', `Tile entry ${i} id must be a positive integer.`);
    }
    if (seen.has(id)) return err('tiles', `Tile id ${id} appears more than once.`);
    if (typeof name !== 'string' || name.length === 0) {
      return err('tiles', `Tile ${id} name must be a non-empty string.`);
    }
    if (image !== null && (typeof image !== 'string' || image.length === 0)) {
      return err('tiles', `Tile ${id} image must be a path or null.`);
    }
    seen.add(id);
    tiles.push({ id, name, image });
  }

  const objects = parseTileObjects(obj.objects, new Set(tiles.map((t) => t.name)));
  if (!objects.ok) return objects;
  return ok({ tileSize: TILE_SIZE, tiles, objects: objects.value });
}

const isOffset = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0;

/**
 * Parses the `objects` table: unique object names, each with at least one part whose
 * tile is in the index, a non-negative integer offset, and a known layer. An optional
 * `repeat` (`'x'` or `'xy'`) needs a full template grid 3 parts wide (3×3 for `'xy'`).
 * A missing table is treated as empty.
 */
function parseTileObjects(raw: unknown, tileNames: ReadonlySet<string>): Result<TileObject[]> {
  if (raw === undefined) return ok([]);
  if (!Array.isArray(raw)) return err('objects', 'Tile index objects must be an array.');
  const seen = new Set<string>();
  const objects: TileObject[] = [];
  for (const [i, o] of raw.entries()) {
    if (typeof o !== 'object' || o === null || Array.isArray(o))
      return err('objects', `Object entry ${i} must be an object.`);
    const { object, parts, repeat } = o as Record<string, unknown>;
    if (typeof object !== 'string' || object.length === 0)
      return err('objects', `Object entry ${i} name must be a non-empty string.`);
    if (seen.has(object)) return err('objects', `Object ${object} appears more than once.`);
    if (!Array.isArray(parts) || parts.length === 0)
      return err('objects', `Object ${object} parts must be a non-empty array.`);
    const out: TileObjectPart[] = [];
    for (const [j, p] of parts.entries()) {
      if (typeof p !== 'object' || p === null)
        return err('objects', `Object ${object} part ${j} must be an object.`);
      const { tile, dx, dy, layer } = p as Record<string, unknown>;
      if (typeof tile !== 'string' || !tileNames.has(tile))
        return err('objects', `Object ${object} part ${j} tile must name a tile in the index.`);
      if (!isOffset(dx) || !isOffset(dy))
        return err(
          'objects',
          `Object ${object} part ${tile} offsets must be non-negative integers.`,
        );
      if (!TILE_OBJECT_LAYERS.includes(layer as TileObjectLayer))
        return err(
          'objects',
          `Object ${object} part ${tile} layer must be floor, objects, or aboveAvatar.`,
        );
      out.push({ tile, dx, dy, layer: layer as TileObjectLayer });
    }
    seen.add(object);
    if (repeat === undefined) {
      objects.push({ object, parts: out });
      continue;
    }
    if (repeat !== 'x' && repeat !== 'xy')
      return err('objects', `Object ${object} repeat must be x or xy.`);
    const cells = new Set(out.map((p) => `${p.dx},${p.dy}`));
    const cols = Math.max(...out.map((p) => p.dx)) + 1;
    const rows = Math.max(...out.map((p) => p.dy)) + 1;
    const full = cells.size === cols * rows && out.length === cells.size;
    if (cols !== 3 || (repeat === 'xy' && rows !== 3) || !full)
      return err('objects', `Object ${object} repeat needs a full template 3 parts wide.`);
    objects.push({ object, parts: out, repeat });
  }
  return ok(objects);
}

/** Phaser texture key for a tile image. */
export function tileTextureKey(entry: TileIndexEntry): string {
  return `tile:${entry.name}`;
}

/** Tiles that have an image to draw (excludes `image: null`, such as `collision`). */
export function drawableTiles(index: TileIndex): TileIndexEntry[] {
  return index.tiles.filter((t) => t.image !== null);
}

/**
 * The layer as rows of tile ids for Phaser, with `EMPTY_CELL` wherever there is no tile
 * (id 0) or the id is not in `drawableIds`, so undrawable ids never render.
 */
export function layerGrid(
  map: GameMap,
  layer: LayerName,
  drawableIds: ReadonlySet<number>,
): number[][] {
  const data = map.layers[layer];
  const rows: number[][] = [];
  for (let row = 0; row < map.height; row++) {
    const cells: number[] = [];
    for (let col = 0; col < map.width; col++) {
      const id = data[row * map.width + col] ?? 0;
      cells.push(id !== 0 && drawableIds.has(id) ? id : EMPTY_CELL);
    }
    rows.push(cells);
  }
  return rows;
}

/** Map size in pixels at the 32×32 Tile size (Req 6.9). */
export function mapPixelSize(map: GameMap): { width: number; height: number } {
  return { width: map.width * TILE_SIZE, height: map.height * TILE_SIZE };
}

export interface WorldData {
  map: GameMap;
  tiles: TileIndex;
}

/** Fetches and parses the office Map_File and tile index through the asset allowlist. */
export async function loadWorldData(assets: AssetLoader): Promise<Result<WorldData>> {
  const [mapText, indexText] = await Promise.all([
    assets.loadMapText(OFFICE_MAP_PATH),
    assets.loadMapText(TILE_INDEX_PATH),
  ]);
  if (!mapText.ok) return mapText;
  if (!indexText.ok) return indexText;
  const map = parseMapFile(mapText.value, OFFICE_MAP_PATH);
  if (!map.ok) return map;
  const tiles = parseTileIndex(indexText.value);
  if (!tiles.ok) return tiles;
  return ok({ map: map.value, tiles: tiles.value });
}
