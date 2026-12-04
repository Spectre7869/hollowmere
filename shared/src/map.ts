/**
 * Map_Loader and Map_Printer (Req 7) plus small map queries used by
 * collision, movement, and Private_Area logic on both client and server.
 *
 * Map_File format (Tiled-compatible JSON):
 * - top-level `width`, `height` (Tiles), `tilewidth`/`tileheight` (must be 32)
 * - `layers`: five `tilelayer`s named floor, walls, objects, aboveAvatar, effects,
 *   each with `data` of length width × height (row-major, index = row*width+col)
 * - an `objectgroup` named `mapObjects` holding MapObjects (pixel rectangles,
 *   `name` = MapObject id, `type` = bookshelf | chalkboard, string `properties`)
 * - an `objectgroup` named `areas` holding Areas (`name`, `type` = private | spawn | public)
 *
 * Nonzero tiles in the `walls` layer are Collision_Tiles.
 */
import { err, ok, type Result } from './result';

export const TILE_SIZE = 32;
export const MIN_MAP_DIMENSION = 1;
export const MAX_MAP_DIMENSION = 512;

export const LAYER_NAMES = ['floor', 'walls', 'objects', 'aboveAvatar', 'effects'] as const;
export type LayerName = (typeof LAYER_NAMES)[number];

/**
 * `fortune` is the crystal ball (Req 61.1); the client places one in the Séance Conference
 * Room when the Map_File has none. `wisp` is the front-desk ghost (Req 63.2), placed by the
 * client in the Lobby.
 */
export const MAP_OBJECT_TYPES = ['bookshelf', 'chalkboard', 'fortune', 'wisp'] as const;
export type MapObjectType = (typeof MAP_OBJECT_TYPES)[number];

export const AREA_TYPES = ['private', 'spawn', 'public'] as const;
export type AreaType = (typeof AREA_TYPES)[number];

/** Object group names used in the Map_File. */
export const MAP_OBJECTS_LAYER = 'mapObjects';
export const AREAS_LAYER = 'areas';

export interface Tile {
  col: number;
  row: number;
}

export interface MapObject {
  id: string;
  type: MapObjectType;
  col: number;
  row: number;
  w: number;
  h: number;
  props: Record<string, string>;
}

export interface Area {
  name: string;
  type: AreaType;
  col: number;
  row: number;
  w: number;
  h: number;
}

export interface GameMap {
  width: number;
  height: number;
  tileSize: 32;
  /** Each layer has exactly width × height entries, index = row*width+col. */
  layers: Record<LayerName, number[]>;
  objects: MapObject[];
  areas: Area[];
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

function isRecord(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function fail<T>(file: string, field: string, message: string): Result<T> {
  return err<T>(field, `${file}: ${message}`);
}

/** A pixel rectangle that must align to the Tile grid and lie inside the Map. */
interface TileRect {
  col: number;
  row: number;
  w: number;
  h: number;
}

function readTileRect(o: Json, width: number, height: number): TileRect | string {
  const { x, y, width: pw, height: ph } = o;
  if (!isNonNegInt(x) || !isNonNegInt(y) || !isNonNegInt(pw) || !isNonNegInt(ph)) {
    return 'x, y, width, and height must be non-negative integers';
  }
  if (x % TILE_SIZE !== 0 || y % TILE_SIZE !== 0 || pw % TILE_SIZE !== 0 || ph % TILE_SIZE !== 0) {
    return `x, y, width, and height must be multiples of ${TILE_SIZE} pixels`;
  }
  const rect = { col: x / TILE_SIZE, row: y / TILE_SIZE, w: pw / TILE_SIZE, h: ph / TILE_SIZE };
  if (rect.w < 1 || rect.h < 1) return 'width and height must be at least 1 Tile';
  if (rect.col + rect.w > width || rect.row + rect.h > height) {
    return 'rectangle extends outside the Map bounds';
  }
  return rect;
}

/** Label used in errors: the object's name when present, otherwise its index. */
function label(o: unknown, index: number): string {
  return isRecord(o) && typeof o.name === 'string' && o.name !== '' ? o.name : `#${index}`;
}

function findLayer(layers: unknown[], name: string, type: string): Json | undefined {
  for (const l of layers) {
    if (isRecord(l) && l.name === name && l.type === type) return l;
  }
  return undefined;
}

function parseObjects(
  file: string,
  group: Json | undefined,
  width: number,
  height: number,
): Result<MapObject[]> {
  if (group === undefined) return ok([]);
  const list = group.objects;
  if (!Array.isArray(list)) {
    return fail(
      file,
      `layers.${MAP_OBJECTS_LAYER}.objects`,
      'MapObject layer must have an objects array',
    );
  }
  const out: MapObject[] = [];
  for (let i = 0; i < list.length; i++) {
    const o: unknown = list[i];
    const field = `objects[${label(o, i)}]`;
    if (!isRecord(o)) return fail(file, field, `MapObject ${label(o, i)} must be an object`);
    if (typeof o.name !== 'string' || o.name === '') {
      return fail(file, field, `MapObject ${label(o, i)} must have a non-empty name`);
    }
    const type = o.type;
    if (typeof type !== 'string' || !(MAP_OBJECT_TYPES as readonly string[]).includes(type)) {
      return fail(file, field, `MapObject ${o.name} has unknown type ${JSON.stringify(type)}`);
    }
    const rect = readTileRect(o, width, height);
    if (typeof rect === 'string') return fail(file, field, `MapObject ${o.name}: ${rect}`);
    const entries: [string, string][] = [];
    if (o.properties !== undefined) {
      if (!Array.isArray(o.properties)) {
        return fail(file, field, `MapObject ${o.name}: properties must be an array`);
      }
      for (const p of o.properties) {
        if (!isRecord(p) || typeof p.name !== 'string' || typeof p.value !== 'string') {
          return fail(
            file,
            field,
            `MapObject ${o.name}: each property needs a string name and value`,
          );
        }
        entries.push([p.name, p.value]);
      }
    }
    // fromEntries defines own data properties, so names like "__proto__" stay plain keys.
    const props: Record<string, string> = Object.fromEntries(entries);
    out.push({ id: o.name, type: type as MapObjectType, ...rect, props });
  }
  return ok(out);
}

function parseAreas(
  file: string,
  group: Json | undefined,
  width: number,
  height: number,
): Result<Area[]> {
  if (group === undefined) return ok([]);
  const list = group.objects;
  if (!Array.isArray(list)) {
    return fail(file, `layers.${AREAS_LAYER}.objects`, 'Area layer must have an objects array');
  }
  const out: Area[] = [];
  for (let i = 0; i < list.length; i++) {
    const a: unknown = list[i];
    const field = `areas[${label(a, i)}]`;
    if (!isRecord(a)) return fail(file, field, `Area ${label(a, i)} must be an object`);
    if (typeof a.name !== 'string' || a.name === '') {
      return fail(file, field, `Area ${label(a, i)} must have a non-empty name`);
    }
    const type = a.type;
    if (typeof type !== 'string' || !(AREA_TYPES as readonly string[]).includes(type)) {
      return fail(
        file,
        field,
        `Area ${a.name} has type ${JSON.stringify(type)}; expected private, spawn, or public`,
      );
    }
    const rect = readTileRect(a, width, height);
    if (typeof rect === 'string') return fail(file, field, `Area ${a.name}: ${rect}`);
    out.push({ name: a.name, type: type as AreaType, ...rect });
  }
  return ok(out);
}

/**
 * Parses a Map_File (Req 7.1–7.5). On failure returns an error whose `field`
 * names the first failing field, Area, or MapObject and whose message names the file.
 */
export function parseMapFile(json: string, name: string): Result<GameMap> {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return fail(name, 'json', `not valid JSON (${detail})`);
  }
  if (!isRecord(doc)) return fail(name, 'json', 'Map_File must be a JSON object');

  const { width, height } = doc;
  for (const [field, v] of [
    ['width', width],
    ['height', height],
  ] as const) {
    if (
      typeof v !== 'number' ||
      !Number.isInteger(v) ||
      v < MIN_MAP_DIMENSION ||
      v > MAX_MAP_DIMENSION
    ) {
      return fail(
        name,
        field,
        `${field} must be an integer from ${MIN_MAP_DIMENSION} to ${MAX_MAP_DIMENSION} Tiles`,
      );
    }
  }
  const w = width as number;
  const h = height as number;

  for (const field of ['tilewidth', 'tileheight'] as const) {
    if (doc[field] !== TILE_SIZE) {
      return fail(name, field, `${field} must be ${TILE_SIZE} pixels`);
    }
  }

  const rawLayers = doc.layers;
  if (!Array.isArray(rawLayers)) return fail(name, 'layers', 'layers must be an array');

  const count = w * h;
  const layers = {} as Record<LayerName, number[]>;
  for (const ln of LAYER_NAMES) {
    const layer = findLayer(rawLayers, ln, 'tilelayer');
    if (layer === undefined) return fail(name, `layers.${ln}`, `missing required tile layer ${ln}`);
    const data = layer.data;
    if (!Array.isArray(data)) {
      return fail(name, `layers.${ln}.data`, `tile layer ${ln} must have a data array`);
    }
    if (data.length !== count) {
      return fail(
        name,
        `layers.${ln}.data`,
        `tile layer ${ln} has ${data.length} tiles; expected width × height = ${count}`,
      );
    }
    for (let i = 0; i < data.length; i++) {
      if (!isNonNegInt(data[i])) {
        return fail(
          name,
          `layers.${ln}.data`,
          `tile layer ${ln} entry ${i} is not a non-negative integer`,
        );
      }
    }
    layers[ln] = data.slice() as number[];
  }

  const objects = parseObjects(name, findLayer(rawLayers, MAP_OBJECTS_LAYER, 'objectgroup'), w, h);
  if (!objects.ok) return objects;
  const areas = parseAreas(name, findLayer(rawLayers, AREAS_LAYER, 'objectgroup'), w, h);
  if (!areas.ok) return areas;

  return ok({
    width: w,
    height: h,
    tileSize: TILE_SIZE,
    layers,
    objects: objects.value,
    areas: areas.value,
  });
}

// ---------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------

/**
 * Formats JSON with 2-space indentation, except arrays of numbers, which are
 * printed on one line. Key order follows insertion order, so callers control
 * the canonical order.
 */
function formatJson(v: unknown, indent: string): string {
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    if (v.every((x) => typeof x === 'number')) return `[${v.join(',')}]`;
    const inner = indent + '  ';
    return `[\n${v.map((x) => inner + formatJson(x, inner)).join(',\n')}\n${indent}]`;
  }
  if (isRecord(v)) {
    const keys = Object.keys(v);
    if (keys.length === 0) return '{}';
    const inner = indent + '  ';
    const body = keys.map((k) => `${inner}${JSON.stringify(k)}: ${formatJson(v[k], inner)}`);
    return `{\n${body.join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(v);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Formats a GameMap as a Tiled-compatible Map_File with a fixed key order (Req 7.6, 7.7). */
export function printMapFile(map: GameMap): string {
  let nextId = 1;
  const tileLayers = LAYER_NAMES.map((ln, i) => ({
    id: i + 1,
    name: ln,
    type: 'tilelayer',
    x: 0,
    y: 0,
    width: map.width,
    height: map.height,
    opacity: 1,
    visible: true,
    data: map.layers[ln],
  }));
  const objectGroup = {
    id: LAYER_NAMES.length + 1,
    name: MAP_OBJECTS_LAYER,
    type: 'objectgroup',
    x: 0,
    y: 0,
    opacity: 1,
    visible: true,
    objects: map.objects.map((o) => ({
      id: nextId++,
      name: o.id,
      type: o.type,
      x: o.col * TILE_SIZE,
      y: o.row * TILE_SIZE,
      width: o.w * TILE_SIZE,
      height: o.h * TILE_SIZE,
      rotation: 0,
      visible: true,
      properties: Object.keys(o.props)
        .sort(compareStrings)
        .map((k) => ({ name: k, type: 'string', value: o.props[k] })),
    })),
  };
  const areaGroup = {
    id: LAYER_NAMES.length + 2,
    name: AREAS_LAYER,
    type: 'objectgroup',
    x: 0,
    y: 0,
    opacity: 1,
    visible: true,
    objects: map.areas.map((a) => ({
      id: nextId++,
      name: a.name,
      type: a.type,
      x: a.col * TILE_SIZE,
      y: a.row * TILE_SIZE,
      width: a.w * TILE_SIZE,
      height: a.h * TILE_SIZE,
      rotation: 0,
      visible: true,
    })),
  };
  const doc = {
    type: 'map',
    version: '1.10',
    orientation: 'orthogonal',
    renderorder: 'right-down',
    infinite: false,
    width: map.width,
    height: map.height,
    tilewidth: TILE_SIZE,
    tileheight: TILE_SIZE,
    nextlayerid: LAYER_NAMES.length + 3,
    nextobjectid: nextId,
    layers: [...tileLayers, objectGroup, areaGroup],
    tilesets: [],
  };
  return formatJson(doc, '') + '\n';
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function inBounds(map: GameMap, t: Tile): boolean {
  return (
    Number.isInteger(t.col) &&
    Number.isInteger(t.row) &&
    t.col >= 0 &&
    t.row >= 0 &&
    t.col < map.width &&
    t.row < map.height
  );
}

/** Indices (row*width+col) of every Collision_Tile: nonzero tiles of the walls layer (Req 7.8). */
export function collisionSet(map: GameMap): Set<number> {
  const out = new Set<number>();
  const walls = map.layers.walls;
  for (let i = 0; i < walls.length; i++) {
    if (walls[i] !== 0) out.add(i);
  }
  return out;
}

/** True when the Tile is inside the Map and is not a Collision_Tile. */
export function isWalkable(map: GameMap, t: Tile): boolean {
  return inBounds(map, t) && map.layers.walls[t.row * map.width + t.col] === 0;
}

function rectContains(r: TileRect, t: Tile): boolean {
  return t.col >= r.col && t.col < r.col + r.w && t.row >= r.row && t.row < r.row + r.h;
}

/** The first Area whose rectangle contains the Tile, or null. */
export function areaContaining(map: GameMap, t: Tile): Area | null {
  return map.areas.find((a) => rectContains(a, t)) ?? null;
}

/** The name of the Private_Area containing the Tile, or null when there is none. */
export function privateAreaIdAt(map: GameMap, t: Tile): string | null {
  return map.areas.find((a) => a.type === 'private' && rectContains(a, t))?.name ?? null;
}

// Task 26.28 builds the rest of the desk changes here: the 'desk' MapObject type,
// INTERACTIVE_OBJECT_TYPES, deskSeat, and the desk checks in parseMapFile.
// doorTiles was added ahead of it for the knock logic (task 26.51).

const FOUR_DIRECTIONS: readonly Tile[] = [
  { col: 0, row: -1 },
  { col: 1, row: 0 },
  { col: 0, row: 1 },
  { col: -1, row: 0 },
];

/**
 * The Door_Tiles of an Area, in row-major order: every walkable Tile outside the
 * Area's rectangle that is 4-directionally adjacent to a walkable Tile inside it.
 */
export function doorTiles(map: GameMap, area: Area): Tile[] {
  const out: Tile[] = [];
  // Only the 1-Tile ring around the rectangle can hold a Door_Tile.
  const rowStart = Math.max(0, area.row - 1);
  const rowEnd = Math.min(map.height - 1, area.row + area.h);
  const colStart = Math.max(0, area.col - 1);
  const colEnd = Math.min(map.width - 1, area.col + area.w);
  for (let row = rowStart; row <= rowEnd; row++) {
    for (let col = colStart; col <= colEnd; col++) {
      const t = { col, row };
      if (rectContains(area, t) || !isWalkable(map, t)) continue;
      const touchesInside = FOUR_DIRECTIONS.some((d) => {
        const n = { col: col + d.col, row: row + d.row };
        return inBounds(map, n) && rectContains(area, n) && isWalkable(map, n);
      });
      if (touchesInside) out.push(t);
    }
  }
  return out;
}
