/**
 * Lighting math (Req 27.2, 27.6, 30.1, 30.2, 30.4, 30.9). Pure: the World_Renderer's
 * darkness pass multiplies each Tile's full-brightness color by `tileLuminance`.
 *
 * "Within 2 Tiles" of a light source is measured as Chebyshev distance (a 5×5 square of
 * Tiles centered on the source). The requirements do not name a metric; Tile grids and
 * the interaction rules (Chebyshev 1 in `nearestInteractive`) use the square form.
 */
import { areaContaining, inBounds, LAYER_NAMES, privateAreaIdAt } from './map';
import type { GameMap, Tile } from './map';

export interface LightSource {
  col: number;
  row: number;
  kind: 'candle' | 'lantern' | 'jackOLantern' | 'aura';
}

/** Light radius in Tiles (Chebyshev) around every light source (Req 30.1). */
export const LIGHT_RADIUS = 2;

/** The Hollowmere Office's moonlit outdoor Area (its spawn Area, Req 30.9). */
export const MOONLIT_AREA_TYPE = 'spawn';

/** Luminance factors, 0..1 of a Tile's full-brightness color. */
export const LUMINANCE = {
  /** Tile in a light radius or a Ceiling_Lit_Area. */
  lit: 1,
  /** Tile in a moonlit outdoor Area (walkable Tiles stay ≥ 0.7, Req 30.2). */
  moonlit: 0.8,
  /** Tile outside every light radius, Lights_On_Mode off (≤ 0.4, Req 30.1). */
  dark: 0.35,
  /** Tile outside every light radius, Lights_On_Mode on (≥ 0.5, Req 27.2). */
  darkLightsOn: 0.6,
  /** Tile outside the local User's Private_Area, Lights_On_Mode off (Req 18.5, ≤ 0.4). */
  privateOutside: 0.3,
  /** Tile outside the local User's Private_Area, Lights_On_Mode on (50–60%, Req 27.6). */
  privateOutsideLightsOn: 0.55,
} as const;

/** Fog opacity scale: 1 by default, 0.3 under Lights_On_Mode (Req 27.2). */
export function fogOpacityScale(lightsOn: boolean): number {
  return lightsOn ? 0.3 : 1;
}

/**
 * Names of the Areas lit as a whole. For the Hollowmere Office every Area is lit; the
 * spawn Area (Pumpkin Patch) is lit by moonlight and every other Area by ceiling lights.
 */
export function litAreasFor(map: GameMap): { ceilingLit: string[]; moonlit: string[] } {
  const ceilingLit: string[] = [];
  const moonlit: string[] = [];
  for (const a of map.areas) (a.type === MOONLIT_AREA_TYPE ? moonlit : ceilingLit).push(a.name);
  return { ceilingLit, moonlit };
}

/** The light kind for a tile-index name, or null when the tile is not a light. */
function kindForTileName(name: string): LightSource['kind'] | null {
  if (name === 'candle') return 'candle';
  if (name === 'jack-o-lantern') return 'jackOLantern';
  if (name === 'lantern') return 'lantern';
  return null;
}

/**
 * Candle, lantern and jack-o'-lantern light sources placed on the Map. `tileNames` maps a
 * Tile id (as in `tile-index.json`) to its name; Tiles on every layer are checked. Aura
 * sources are dynamic and added by the caller.
 */
export function lightSourcesFromMap(
  map: GameMap,
  tileNames: ReadonlyMap<number, string> | Readonly<Record<number, string>>,
): LightSource[] {
  const nameOf = (id: number): string | undefined =>
    tileNames instanceof Map ? tileNames.get(id) : (tileNames as Record<number, string>)[id];
  const out: LightSource[] = [];
  for (let row = 0; row < map.height; row++) {
    for (let col = 0; col < map.width; col++) {
      for (const layer of LAYER_NAMES) {
        const id = map.layers[layer][row * map.width + col] ?? 0;
        if (id === 0) continue;
        const name = nameOf(id);
        const kind = name === undefined ? null : kindForTileName(name);
        if (kind !== null) out.push({ col, row, kind });
      }
    }
  }
  return out;
}

/**
 * Luminance of every Tile (index `row * width + col`) outside any Private_Area view: the
 * `tileLuminance` of each Tile, except that the wall Tiles enclosing a lit Area (see
 * `privateAreaInsideTiles`) take the Area's own luminance, so a lit room is never framed
 * by dark walls, and the Tiles touching an Area (its doorways) take its luminance too, so a
 * doorway between two lit rooms is not a dark patch. This is a deliberate softening of
 * Req 30.1 for Tiles outside every Area: it keeps the office bright (product.md). Only
 * Tiles far from every Area and light source can be dark.
 */
export function ambientLuminanceGrid(
  map: GameMap,
  lights: readonly LightSource[],
  litAreas: { ceilingLit: readonly string[]; moonlit: readonly string[] },
  lightsOn: boolean,
): number[] {
  const all = [...litAreas.ceilingLit, ...litAreas.moonlit];
  const grid: number[] = new Array<number>(map.width * map.height).fill(0);
  const opts = { lightsOn, insidePrivateAreaId: null };
  for (let row = 0; row < map.height; row++) {
    for (let col = 0; col < map.width; col++) {
      grid[row * map.width + col] = tileLuminance(map, { col, row }, lights, all, opts);
    }
  }
  for (const area of map.areas) {
    const level = litAreas.moonlit.includes(area.name)
      ? LUMINANCE.moonlit
      : litAreas.ceilingLit.includes(area.name)
        ? LUMINANCE.lit
        : null;
    if (level === null) continue;
    const ring = privateAreaInsideTiles(map, area);
    for (let i = 0; i < ring.length; i++) {
      if (ring[i] === true) grid[i] = Math.max(grid[i] ?? 0, level);
    }
    // A doorway belongs to the room it opens into: Tiles touching the Area (Chebyshev 1).
    for (
      let row = Math.max(0, area.row - 1);
      row <= Math.min(map.height - 1, area.row + area.h);
      row++
    ) {
      for (
        let col = Math.max(0, area.col - 1);
        col <= Math.min(map.width - 1, area.col + area.w);
        col++
      ) {
        const i = row * map.width + col;
        grid[i] = Math.max(grid[i] ?? 0, level);
      }
    }
  }
  return grid;
}

function inLight(t: Tile, lights: readonly LightSource[]): boolean {
  return lights.some(
    (l) => Math.max(Math.abs(l.col - t.col), Math.abs(l.row - t.row)) <= LIGHT_RADIUS,
  );
}

function inAreaNamed(map: GameMap, t: Tile, names: readonly string[]): boolean {
  return map.areas.some(
    (a) =>
      names.includes(a.name) &&
      t.col >= a.col &&
      t.col < a.col + a.w &&
      t.row >= a.row &&
      t.row < a.row + a.h,
  );
}

/**
 * True when the Tile is within 2 Tiles (Chebyshev) of a light source or inside a lit Area.
 * `litAreas` is the Area names to treat as lit (ceiling-lit and moonlit combined).
 */
export function isLit(
  map: GameMap,
  t: Tile,
  lights: readonly LightSource[],
  litAreas: readonly string[],
): boolean {
  if (!inBounds(map, t)) return false;
  return inLight(t, lights) || inAreaNamed(map, t, litAreas);
}

/**
 * The wall ring drawn as part of a Private_Area: 2 rows above (a 2-Tile wall's top edge and
 * front face), 1 column on each side, and 1 row below. Area rectangles cover room interiors
 * only, so without the ring a room's own walls would darken while its floor stays bright.
 */
export const PRIVATE_AREA_RING = { above: 2, side: 1, below: 1 } as const;

const inRect = (r: { col: number; row: number; w: number; h: number }, col: number, row: number) =>
  col >= r.col && col < r.col + r.w && row >= r.row && row < r.row + r.h;

/**
 * One flag per Tile (index `row * width + col`): true when the Tile counts as inside
 * `area` for the Private_Area overlay: the rectangle itself, plus the enclosing wall Tiles.
 * A ring cell counts only when it is a Collision_Tile (walls layer non-zero) that belongs
 * to no Area, so walkable Tiles outside the room (doorways, corridors, other rooms) are
 * always outside.
 */
export function privateAreaInsideTiles(
  map: GameMap,
  area: { col: number; row: number; w: number; h: number },
): boolean[] {
  const inside = new Array<boolean>(map.width * map.height).fill(false);
  const ring = {
    col: area.col - PRIVATE_AREA_RING.side,
    row: area.row - PRIVATE_AREA_RING.above,
    w: area.w + 2 * PRIVATE_AREA_RING.side,
    h: area.h + PRIVATE_AREA_RING.above + PRIVATE_AREA_RING.below,
  };
  for (let row = Math.max(0, ring.row); row < Math.min(map.height, ring.row + ring.h); row++) {
    for (let col = Math.max(0, ring.col); col < Math.min(map.width, ring.col + ring.w); col++) {
      const i = row * map.width + col;
      if (inRect(area, col, row)) {
        inside[i] = true;
        continue;
      }
      const wall = (map.layers.walls[i] ?? 0) !== 0;
      inside[i] = wall && !map.areas.some((a) => inRect(a, col, row));
    }
  }
  return inside;
}

/**
 * Luminance factor 0..1 applied to the Tile's full-brightness color.
 *
 * - Inside a Private_Area (`insidePrivateAreaId`), every Tile outside it gets the overlay
 *   value: 0.3 normally, 0.55 under Lights_On_Mode (50–60%, fog included). "Outside" means
 *   outside `insideTiles` when given (the renderer passes `privateAreaInsideTiles`, which
 *   keeps the room's wall ring bright), else outside the Area rectangle.
 * - Otherwise a lit Tile gets 1 (0.8 when its only light is moonlight) and any other Tile
 *   gets 0.35 (≤ 40%), or 0.6 under Lights_On_Mode (≥ 50%). The cap applies only to Tiles
 *   outside every light radius, so lit walls and furniture are not capped.
 */
export function tileLuminance(
  map: GameMap,
  t: Tile,
  lights: readonly LightSource[],
  litAreas: readonly string[],
  opts: {
    lightsOn: boolean;
    insidePrivateAreaId: string | null;
    insideTiles?: readonly boolean[];
  },
): number {
  const { lightsOn, insidePrivateAreaId, insideTiles } = opts;
  if (
    insidePrivateAreaId !== null &&
    map.areas.some((a) => a.type === 'private' && a.name === insidePrivateAreaId)
  ) {
    const inside =
      insideTiles === undefined
        ? privateAreaIdAt(map, t) === insidePrivateAreaId
        : inBounds(map, t) && insideTiles[t.row * map.width + t.col] === true;
    if (!inside) return lightsOn ? LUMINANCE.privateOutsideLightsOn : LUMINANCE.privateOutside;
    // A ring wall belongs to no Area, so it is lit with the room instead of by the usual rules.
    if (insideTiles !== undefined && privateAreaIdAt(map, t) !== insidePrivateAreaId)
      return LUMINANCE.lit;
  }
  if (!isLit(map, t, lights, litAreas)) {
    return lightsOn ? LUMINANCE.darkLightsOn : LUMINANCE.dark;
  }
  if (inLight(t, lights)) return LUMINANCE.lit;
  const area = areaContaining(map, t);
  // Lit only by its Area: moonlit Areas are dimmer than ceiling-lit ones.
  return area !== null && area.type === MOONLIT_AREA_TYPE ? LUMINANCE.moonlit : LUMINANCE.lit;
}
