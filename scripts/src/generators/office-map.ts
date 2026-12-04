/**
 * Hollowmere Office Template map generator (Req 6.3–6.15, 29.15). Writes:
 *
 * - `maps/hollowmere-office.json`: the Template Map_File, printed by
 *   `printMapFile` and checked with `parseMapFile`.
 * - `maps/tile-index.json`: the tile id → image table for every Map_File
 *   tile layer (`OFFICE_TILES`), plus the Multi_Tile_Object part
 *   arrangements (`objects`, copied from `TILE_OBJECTS`). Id 0 means "no
 *   tile". The `collision` id has no image: it marks a Collision_Tile under
 *   blocking furniture and graves and draws nothing. From now on ids are
 *   stable, because Spaces store a copy of the Template map.
 *
 * Layout (60×46 Tiles; walls are 2 Tiles tall wherever floor lies below):
 *
 *   row 0–1    outer wall: light top + light face (one material along the whole
 *              wall), wall décor on the face, no windows
 *   row 2–11   Séance Conference Room (1–16) | The Library (18–33) |
 *              Focus Room (35–42) | Crypt Server Room (44–58)
 *   row 12–13  wall (top + face) with a doorway into each private room
 *   row 14–19  Open Office (1–20)  | Lobby (22–37, rows 14–27) | Break Room (39–58)
 *   row 20–21  wall (top + face) with doorways
 *   row 22–27  Game Room (1–20)    | Lobby                     | Lounge (39–58)
 *   row 28–29  front wall (top + face): 4-Tile Lobby front door under an awning
 *   row 30–44  Pumpkin Patch (spawn): varied grass, dirt paths, pumpkins, autumn
 *              trees, a fenced graveyard of tombstones and open graves in the
 *              left corner under a few soft fog wisps
 *   row 45     iron fence (also columns 0 and 59 beside the courtyard)
 *
 * Rooms are furnished in symmetric, grid-aligned zones (see `FURNISHINGS`).
 * Desks, tables, counters, sofas, shelves, and other large furniture block
 * movement; office chairs, armchairs, bean bags, rugs, and small décor are
 * walkable, so an Avatar can walk onto the chair below a desk and sit there.
 *
 * Area rectangles cover room interiors only, so wall and doorway Tiles belong
 * to no Area and Area rectangles never overlap. The layout is fixed; `rng`
 * only scatters pumpkins, grass variants, graveyard fog, and dust.
 */
import type { Area, GameMap, LayerName, MapObject } from '@hollowmere/shared';
import { LAYER_NAMES, SPAWN_AREA_NAME } from '@hollowmere/shared';
import type { AssetGenerator } from '../generator';
import type { Rng } from '../rng';
import { TILE_OBJECTS, objectSize, sizedParts, tileObjectPartPath, type TileObject } from './tiles';

export const OFFICE_MAP_FILE = 'maps/hollowmere-office.json';
export const TILE_INDEX_FILE = 'maps/tile-index.json';

export const MAP_WIDTH = 60;
export const MAP_HEIGHT = 46;

/** Tile ids used in the Map_File layers. Never renumber: stored Space maps use them. */
export const T = {
  FLOOR_WOOD: 1,
  /** Was `floor-herringbone`; the busy herringbone floor became the brick-bond corridor floor. */
  FLOOR_BRICK_BOND: 2,
  FLOOR_CARPET_PURPLE: 3,
  FLOOR_CARPET_ORANGE: 4,
  FLOOR_CARPET_TEAL: 5,
  FLOOR_CHECKER: 6,
  WALL_LIGHT_TOP: 7,
  WALL_LIGHT_FACE: 8,
  // 9 is retired: it was `wall-light-window`. Windows are gone (Req 29.14); never reuse 9.
  WALL_ACCENT_TOP: 10,
  WALL_ACCENT_FACE: 11,
  GRASS: 12,
  DIRT_PATH: 13,
  PUMPKIN: 14,
  TOMBSTONE: 15,
  OPEN_GRAVE: 16,
  IRON_FENCE: 17,
  OFFICE_CHAIR: 18,
  BEAN_BAG: 19,
  POTTED_PLANT: 20,
  WATER_COOLER: 21,
  BOOKSHELF: 22,
  // 23 is retired: it was the single-tile `whiteboard`, now the 2×1 `whiteboard`
  // Multi_Tile_Object (`whiteboard-left`, `whiteboard-right`). Never reuse 23.
  JACK_O_LANTERN: 24,
  CANDLE: 25,
  CAULDRON_COFFEE_POT: 26,
  GHOST_PLUSH: 27,
  COBWEB_TL: 28,
  COBWEB_TR: 29,
  SERVER_RACK: 30,
  DESK_LEFT: 31,
  DESK_RIGHT: 32,
  SOFA_LEFT: 33,
  SOFA_MID: 34,
  SOFA_RIGHT: 35,
  VENDING_MACHINE_TOP: 36,
  VENDING_MACHINE_BOTTOM: 37,
  PING_PONG_TABLE_TL: 38,
  PING_PONG_TABLE_TR: 39,
  PING_PONG_TABLE_BL: 40,
  PING_PONG_TABLE_BR: 41,
  MONSTERA_BOTTOM: 42,
  AUTUMN_TREE_TRUNK_L: 43,
  AUTUMN_TREE_TRUNK_R: 44,
  STRING_LIGHTS: 45,
  AWNING: 46,
  MONSTERA_TOP: 47,
  AUTUMN_TREE_CROWN_TL: 48,
  AUTUMN_TREE_CROWN_TR: 49,
  FOG: 50,
  DUST: 51,
  RAIN: 52,
  EMBERS: 53,
  COLLISION: 54,
  FLOOR_CARPET_GREY: 55,
  FLOOR_CARPET_NAVY: 56,
  RUG_TL: 57,
  RUG_TM: 58,
  RUG_TR: 59,
  RUG_BL: 60,
  RUG_BM: 61,
  RUG_BR: 62,
  WALL_LIGHT_SIDE: 63,
  WALL_ACCENT_SIDE: 64,
  WALL_PICTURE: 65,
  WALL_POSTER: 66,
  WALL_CLOCK: 67,
  WALL_BANNER: 68,
  WHITEBOARD_LEFT: 69,
  WHITEBOARD_RIGHT: 70,
  DESK_DUAL_LEFT: 71,
  DESK_DUAL_RIGHT: 72,
  DESK_LAPTOP_LEFT: 73,
  DESK_LAPTOP_RIGHT: 74,
  ARMCHAIR: 75,
  COFFEE_TABLE_LEFT: 76,
  COFFEE_TABLE_RIGHT: 77,
  KITCHEN_COUNTER_LEFT: 78,
  KITCHEN_COUNTER_MID: 79,
  KITCHEN_COUNTER_RIGHT: 80,
  FRIDGE: 81,
  COFFEE_MACHINE: 82,
  MEETING_TABLE_TL: 83,
  MEETING_TABLE_TM: 84,
  MEETING_TABLE_TR: 85,
  MEETING_TABLE_BL: 86,
  MEETING_TABLE_BM: 87,
  MEETING_TABLE_BR: 88,
  COFFEE_TABLE_MID: 89,
  GRASS_TUFTS: 90,
  GRASS_LEAVES: 91,
  MEETING_TABLE_LONG_TL: 92,
  MEETING_TABLE_LONG_TML: 93,
  MEETING_TABLE_LONG_TCL: 94,
  MEETING_TABLE_LONG_TCR: 95,
  MEETING_TABLE_LONG_TMR: 96,
  MEETING_TABLE_LONG_TR: 97,
  MEETING_TABLE_LONG_BL: 98,
  MEETING_TABLE_LONG_BML: 99,
  MEETING_TABLE_LONG_BCL: 100,
  MEETING_TABLE_LONG_BCR: 101,
  MEETING_TABLE_LONG_BMR: 102,
  MEETING_TABLE_LONG_BR: 103,
  /** Office chair facings, named by the direction the seat faces; `OFFICE_CHAIR` is the back view. */
  OFFICE_CHAIR_FRONT: 104,
  OFFICE_CHAIR_LEFT: 105,
  OFFICE_CHAIR_RIGHT: 106,
  /** Middle row of the stretchable 3×3 `rug` template (Req 6.17). */
  RUG_ML: 107,
  RUG_MM: 108,
  RUG_MR: 109,
  /** The stretchable Lobby front desk; the middle part repeats. */
  RECEPTION_COUNTER_LEFT: 110,
  RECEPTION_COUNTER_MID: 111,
  RECEPTION_COUNTER_RIGHT: 112,
} as const;
export type TileId = (typeof T)[keyof typeof T];

export interface TileIndexEntry {
  id: TileId;
  name: string;
  /** Path relative to `assets/`, or null for the invisible collision marker. */
  image: string | null;
}

const tile = (id: TileId, name: string, image: string | null): TileIndexEntry => ({
  id,
  name,
  image,
});

/**
 * Every tile id with its name and image. Multi_Tile_Object parts are named
 * `{object}-{part}` exactly as in `TILE_OBJECTS`, which is how the map
 * generator finds a part's id.
 */
export const OFFICE_TILES: readonly TileIndexEntry[] = [
  tile(T.FLOOR_WOOD, 'floor-wood', 'tiles/floor/wood.png'),
  tile(T.FLOOR_BRICK_BOND, 'floor-brick-bond', 'tiles/floor/brick-bond.png'),
  tile(T.FLOOR_CARPET_GREY, 'floor-carpet-grey', 'tiles/floor/carpet-grey.png'),
  tile(T.FLOOR_CARPET_NAVY, 'floor-carpet-navy', 'tiles/floor/carpet-navy.png'),
  tile(T.FLOOR_CARPET_PURPLE, 'floor-carpet-purple', 'tiles/floor/carpet-purple.png'),
  tile(T.FLOOR_CARPET_ORANGE, 'floor-carpet-orange', 'tiles/floor/carpet-orange.png'),
  tile(T.FLOOR_CARPET_TEAL, 'floor-carpet-teal', 'tiles/floor/carpet-teal.png'),
  tile(T.FLOOR_CHECKER, 'floor-checker', 'tiles/floor/checker.png'),
  tile(T.WALL_LIGHT_TOP, 'wall-light-top', 'tiles/walls/light-top.png'),
  tile(T.WALL_LIGHT_FACE, 'wall-light-face', 'tiles/walls/light-face.png'),
  tile(T.WALL_LIGHT_SIDE, 'wall-light-side', 'tiles/walls/light-side.png'),
  tile(T.WALL_ACCENT_TOP, 'wall-accent-top', 'tiles/walls/accent-top.png'),
  tile(T.WALL_ACCENT_FACE, 'wall-accent-face', 'tiles/walls/accent-face.png'),
  tile(T.WALL_ACCENT_SIDE, 'wall-accent-side', 'tiles/walls/accent-side.png'),
  tile(T.WALL_PICTURE, 'wall-picture', 'tiles/walls/wall-picture.png'),
  tile(T.WALL_POSTER, 'wall-poster', 'tiles/walls/wall-poster.png'),
  tile(T.WALL_CLOCK, 'wall-clock', 'tiles/walls/wall-clock.png'),
  tile(T.WALL_BANNER, 'wall-banner', 'tiles/walls/wall-banner.png'),
  tile(T.GRASS, 'grass', 'tiles/courtyard/grass.png'),
  tile(T.GRASS_TUFTS, 'grass-tufts', 'tiles/courtyard/grass-tufts.png'),
  tile(T.GRASS_LEAVES, 'grass-leaves', 'tiles/courtyard/grass-leaves.png'),
  tile(T.DIRT_PATH, 'dirt-path', 'tiles/courtyard/dirt-path.png'),
  tile(T.PUMPKIN, 'pumpkin', 'tiles/courtyard/pumpkin.png'),
  tile(T.TOMBSTONE, 'tombstone', 'tiles/courtyard/tombstone.png'),
  tile(T.OPEN_GRAVE, 'open-grave', 'tiles/courtyard/open-grave.png'),
  tile(T.IRON_FENCE, 'iron-fence', 'tiles/courtyard/iron-fence.png'),
  tile(T.OFFICE_CHAIR, 'office-chair', 'tiles/objects/office-chair.png'),
  tile(T.OFFICE_CHAIR_FRONT, 'office-chair-front', 'tiles/objects/office-chair-front.png'),
  tile(T.OFFICE_CHAIR_LEFT, 'office-chair-left', 'tiles/objects/office-chair-left.png'),
  tile(T.OFFICE_CHAIR_RIGHT, 'office-chair-right', 'tiles/objects/office-chair-right.png'),
  tile(T.BEAN_BAG, 'bean-bag', 'tiles/objects/bean-bag.png'),
  tile(T.POTTED_PLANT, 'potted-plant', 'tiles/objects/potted-plant.png'),
  tile(T.WATER_COOLER, 'water-cooler', 'tiles/objects/water-cooler.png'),
  tile(T.BOOKSHELF, 'bookshelf', 'tiles/objects/bookshelf.png'),
  tile(T.ARMCHAIR, 'armchair', 'tiles/objects/armchair.png'),
  tile(T.FRIDGE, 'fridge', 'tiles/objects/fridge.png'),
  tile(T.COFFEE_MACHINE, 'coffee-machine', 'tiles/objects/coffee-machine.png'),
  tile(T.JACK_O_LANTERN, 'jack-o-lantern', 'tiles/objects/jack-o-lantern.png'),
  tile(T.CANDLE, 'candle', 'tiles/objects/candle.png'),
  tile(T.CAULDRON_COFFEE_POT, 'cauldron-coffee-pot', 'tiles/objects/cauldron-coffee-pot.png'),
  tile(T.GHOST_PLUSH, 'ghost-plush', 'tiles/objects/ghost-plush.png'),
  tile(T.COBWEB_TL, 'cobweb-tl', 'tiles/objects/cobweb-tl.png'),
  tile(T.COBWEB_TR, 'cobweb-tr', 'tiles/objects/cobweb-tr.png'),
  tile(T.SERVER_RACK, 'server-rack', 'tiles/objects/server-rack.png'),
  tile(T.DESK_LEFT, 'desk-left', 'tiles/objects/desk-left.png'),
  tile(T.DESK_RIGHT, 'desk-right', 'tiles/objects/desk-right.png'),
  tile(T.SOFA_LEFT, 'sofa-left', 'tiles/objects/sofa-left.png'),
  tile(T.SOFA_MID, 'sofa-mid', 'tiles/objects/sofa-mid.png'),
  tile(T.SOFA_RIGHT, 'sofa-right', 'tiles/objects/sofa-right.png'),
  tile(T.VENDING_MACHINE_TOP, 'vending-machine-top', 'tiles/objects/vending-machine-top.png'),
  tile(
    T.VENDING_MACHINE_BOTTOM,
    'vending-machine-bottom',
    'tiles/objects/vending-machine-bottom.png',
  ),
  tile(T.PING_PONG_TABLE_TL, 'ping-pong-table-tl', 'tiles/objects/ping-pong-table-tl.png'),
  tile(T.PING_PONG_TABLE_TR, 'ping-pong-table-tr', 'tiles/objects/ping-pong-table-tr.png'),
  tile(T.PING_PONG_TABLE_BL, 'ping-pong-table-bl', 'tiles/objects/ping-pong-table-bl.png'),
  tile(T.PING_PONG_TABLE_BR, 'ping-pong-table-br', 'tiles/objects/ping-pong-table-br.png'),
  tile(T.MONSTERA_BOTTOM, 'monstera-bottom', 'tiles/objects/monstera-bottom.png'),
  tile(T.AUTUMN_TREE_TRUNK_L, 'autumn-tree-trunk-l', 'tiles/objects/autumn-tree-trunk-l.png'),
  tile(T.AUTUMN_TREE_TRUNK_R, 'autumn-tree-trunk-r', 'tiles/objects/autumn-tree-trunk-r.png'),
  tile(T.DESK_DUAL_LEFT, 'desk-dual-left', 'tiles/objects/desk-dual-left.png'),
  tile(T.DESK_DUAL_RIGHT, 'desk-dual-right', 'tiles/objects/desk-dual-right.png'),
  tile(T.DESK_LAPTOP_LEFT, 'desk-laptop-left', 'tiles/objects/desk-laptop-left.png'),
  tile(T.DESK_LAPTOP_RIGHT, 'desk-laptop-right', 'tiles/objects/desk-laptop-right.png'),
  tile(T.COFFEE_TABLE_LEFT, 'coffee-table-left', 'tiles/objects/coffee-table-left.png'),
  tile(T.COFFEE_TABLE_MID, 'coffee-table-mid', 'tiles/objects/coffee-table-mid.png'),
  tile(T.COFFEE_TABLE_RIGHT, 'coffee-table-right', 'tiles/objects/coffee-table-right.png'),
  tile(T.KITCHEN_COUNTER_LEFT, 'kitchen-counter-left', 'tiles/objects/kitchen-counter-left.png'),
  tile(T.KITCHEN_COUNTER_MID, 'kitchen-counter-mid', 'tiles/objects/kitchen-counter-mid.png'),
  tile(T.KITCHEN_COUNTER_RIGHT, 'kitchen-counter-right', 'tiles/objects/kitchen-counter-right.png'),
  tile(T.MEETING_TABLE_TL, 'meeting-table-tl', 'tiles/objects/meeting-table-tl.png'),
  tile(T.MEETING_TABLE_TM, 'meeting-table-tm', 'tiles/objects/meeting-table-tm.png'),
  tile(T.MEETING_TABLE_TR, 'meeting-table-tr', 'tiles/objects/meeting-table-tr.png'),
  tile(T.MEETING_TABLE_BL, 'meeting-table-bl', 'tiles/objects/meeting-table-bl.png'),
  tile(T.MEETING_TABLE_BM, 'meeting-table-bm', 'tiles/objects/meeting-table-bm.png'),
  tile(T.MEETING_TABLE_BR, 'meeting-table-br', 'tiles/objects/meeting-table-br.png'),
  ...(
    [
      [T.MEETING_TABLE_LONG_TL, 'tl'],
      [T.MEETING_TABLE_LONG_TML, 'tml'],
      [T.MEETING_TABLE_LONG_TCL, 'tcl'],
      [T.MEETING_TABLE_LONG_TCR, 'tcr'],
      [T.MEETING_TABLE_LONG_TMR, 'tmr'],
      [T.MEETING_TABLE_LONG_TR, 'tr'],
      [T.MEETING_TABLE_LONG_BL, 'bl'],
      [T.MEETING_TABLE_LONG_BML, 'bml'],
      [T.MEETING_TABLE_LONG_BCL, 'bcl'],
      [T.MEETING_TABLE_LONG_BCR, 'bcr'],
      [T.MEETING_TABLE_LONG_BMR, 'bmr'],
      [T.MEETING_TABLE_LONG_BR, 'br'],
    ] as const
  ).map(([id, p]) =>
    tile(id, `meeting-table-long-${p}`, `tiles/objects/meeting-table-long-${p}.png`),
  ),
  tile(
    T.RECEPTION_COUNTER_LEFT,
    'reception-counter-left',
    'tiles/objects/reception-counter-left.png',
  ),
  tile(T.RECEPTION_COUNTER_MID, 'reception-counter-mid', 'tiles/objects/reception-counter-mid.png'),
  tile(
    T.RECEPTION_COUNTER_RIGHT,
    'reception-counter-right',
    'tiles/objects/reception-counter-right.png',
  ),
  tile(T.WHITEBOARD_LEFT, 'whiteboard-left', 'tiles/objects/whiteboard-left.png'),
  tile(T.WHITEBOARD_RIGHT, 'whiteboard-right', 'tiles/objects/whiteboard-right.png'),
  tile(T.RUG_TL, 'rug-tl', 'tiles/floor/rug-tl.png'),
  tile(T.RUG_TM, 'rug-tm', 'tiles/floor/rug-tm.png'),
  tile(T.RUG_TR, 'rug-tr', 'tiles/floor/rug-tr.png'),
  tile(T.RUG_ML, 'rug-ml', 'tiles/floor/rug-ml.png'),
  tile(T.RUG_MM, 'rug-mm', 'tiles/floor/rug-mm.png'),
  tile(T.RUG_MR, 'rug-mr', 'tiles/floor/rug-mr.png'),
  tile(T.RUG_BL, 'rug-bl', 'tiles/floor/rug-bl.png'),
  tile(T.RUG_BM, 'rug-bm', 'tiles/floor/rug-bm.png'),
  tile(T.RUG_BR, 'rug-br', 'tiles/floor/rug-br.png'),
  tile(T.STRING_LIGHTS, 'string-lights', 'tiles/above/string-lights.png'),
  tile(T.AWNING, 'awning', 'tiles/above/awning.png'),
  tile(T.MONSTERA_TOP, 'monstera-top', 'tiles/above/monstera-top.png'),
  tile(T.AUTUMN_TREE_CROWN_TL, 'autumn-tree-crown-tl', 'tiles/above/autumn-tree-crown-tl.png'),
  tile(T.AUTUMN_TREE_CROWN_TR, 'autumn-tree-crown-tr', 'tiles/above/autumn-tree-crown-tr.png'),
  tile(T.FOG, 'fog', 'tiles/effects/fog.png'),
  tile(T.DUST, 'dust', 'tiles/effects/dust.png'),
  tile(T.RAIN, 'rain', 'tiles/effects/rain.png'),
  tile(T.EMBERS, 'embers', 'tiles/effects/embers.png'),
  tile(T.COLLISION, 'collision', null),
];

const ID_BY_NAME = new Map<string, TileId>(OFFICE_TILES.map((t) => [t.name, t.id]));

function idOf(name: string): TileId {
  const id = ID_BY_NAME.get(name);
  if (id === undefined) throw new Error(`no tile named ${name} in the tile index`);
  return id;
}

const OBJECT_BY_NAME = new Map<string, TileObject>(TILE_OBJECTS.map((o) => [o.object, o]));

// Every Multi_Tile_Object part has a tile id whose image is that part's asset.
for (const obj of TILE_OBJECTS) {
  for (const p of obj.parts) {
    const entry = OFFICE_TILES.find((t) => t.name === p.tile);
    if (entry?.image !== tileObjectPartPath(p)) {
      throw new Error(`tile index entry for ${p.tile} must use ${tileObjectPartPath(p)}`);
    }
  }
}

export const SPAWN_AREA = SPAWN_AREA_NAME;

const BUILDING_FRONT_TOP = 28;
const BUILDING_FRONT_FACE = 29;
const FENCE_ROW = MAP_HEIGHT - 1;

interface Room {
  area: Area;
  floor: TileId;
}

const room = (
  name: string,
  type: Area['type'],
  col: number,
  row: number,
  w: number,
  h: number,
  floor: TileId,
): Room => ({ area: { name, type, col, row, w, h }, floor });

/** The 10 named Areas (Req 6.3, 6.4), Spawn_Area first. */
const ROOMS: readonly Room[] = [
  room(SPAWN_AREA, 'spawn', 1, 30, 58, 15, T.GRASS),
  room('Lobby', 'public', 22, 14, 16, 14, T.FLOOR_BRICK_BOND),
  room('Open Office', 'public', 1, 14, 20, 6, T.FLOOR_WOOD),
  room('Break Room', 'public', 39, 14, 20, 6, T.FLOOR_CHECKER),
  room('Lounge', 'public', 39, 22, 20, 6, T.FLOOR_WOOD),
  room('Game Room', 'public', 1, 22, 20, 6, T.FLOOR_CARPET_GREY),
  room('Séance Conference Room', 'private', 1, 2, 16, 10, T.FLOOR_CARPET_PURPLE),
  room('The Library', 'private', 18, 2, 16, 10, T.FLOOR_CARPET_NAVY),
  room('Focus Room', 'private', 35, 2, 8, 10, T.FLOOR_WOOD),
  room('Crypt Server Room', 'private', 44, 2, 15, 10, T.FLOOR_CARPET_TEAL),
];

interface Door {
  col: number;
  row: number;
  w: number;
  h: number;
  floor: TileId;
  /** Direction an Avatar walks through: 'v' for a horizontal wall, 'h' for a vertical one. */
  axis: 'v' | 'h';
}

const door = (
  col: number,
  row: number,
  w: number,
  h: number,
  floor: TileId,
  axis: Door['axis'],
): Door => ({ col, row, w, h, floor, axis });

/**
 * Doorways, all at least 2 Tiles wide and centered on the room they open
 * into where the widths allow. Side doorways through a 1-Tile vertical wall
 * sit in the top two rows of the room below a horizontal wall, so the wall
 * face above the doorway continues that wall's face run and no stray wall
 * stub is drawn above the doorway.
 */
const DOORS: readonly Door[] = [
  door(8, 12, 2, 2, T.FLOOR_WOOD, 'v'), // Séance Conference Room ↔ Open Office
  door(25, 12, 2, 2, T.FLOOR_CARPET_NAVY, 'v'), // The Library ↔ Lobby
  door(38, 12, 2, 2, T.FLOOR_WOOD, 'v'), // Focus Room ↔ Lobby and Break Room
  door(50, 12, 3, 2, T.FLOOR_CARPET_TEAL, 'v'), // Crypt Server Room ↔ Break Room
  door(21, 14, 1, 2, T.FLOOR_BRICK_BOND, 'h'), // Open Office ↔ Lobby
  door(21, 22, 1, 2, T.FLOOR_BRICK_BOND, 'h'), // Game Room ↔ Lobby
  door(38, 14, 1, 2, T.FLOOR_BRICK_BOND, 'h'), // Break Room ↔ Lobby
  door(38, 22, 1, 2, T.FLOOR_BRICK_BOND, 'h'), // Lounge ↔ Lobby
  door(10, 20, 2, 2, T.FLOOR_WOOD, 'v'), // Open Office ↔ Game Room
  door(48, 20, 2, 2, T.FLOOR_CHECKER, 'v'), // Break Room ↔ Lounge
  door(28, BUILDING_FRONT_TOP, 4, 2, T.FLOOR_BRICK_BOND, 'v'), // Lobby front door
];

/**
 * Wall_Decor_Tiles on building wall faces (Req 6.18), placed in mirrored
 * pairs or centered over the room below. No windows (Req 29.14).
 */
const WALL_DECOR_PLACES: ReadonlyArray<readonly [col: number, row: number, id: TileId]> = [
  // back wall over the private rooms
  [4, 1, T.WALL_PICTURE],
  [13, 1, T.WALL_PICTURE],
  [23, 1, T.WALL_POSTER],
  [28, 1, T.WALL_POSTER],
  [37, 1, T.WALL_CLOCK],
  [40, 1, T.WALL_CLOCK],
  [47, 1, T.WALL_BANNER],
  [51, 1, T.WALL_POSTER],
  [55, 1, T.WALL_BANNER],
  // wall over the Open Office, Lobby, and Break Room
  [4, 13, T.WALL_PICTURE],
  [17, 13, T.WALL_PICTURE],
  [29, 13, T.WALL_BANNER],
  [30, 13, T.WALL_BANNER],
  [45, 13, T.WALL_CLOCK],
  [56, 13, T.WALL_POSTER],
  // wall over the Game Room and the Lounge
  [5, 21, T.WALL_POSTER],
  [16, 21, T.WALL_POSTER],
  [43, 21, T.WALL_PICTURE],
  [54, 21, T.WALL_PICTURE],
];

/**
 * Floor patches drawn over a room's floor before furniture goes on: a carpet
 * patch under each Open Office desk pod (Req 6.17), one Tile wider than the
 * pod on each side. The Lobby walkway from the front door to the front desk
 * stays plain brick-bond so the floor recedes.
 */
const FLOOR_PATCHES: ReadonlyArray<
  readonly [col: number, row: number, w: number, h: number, floor: TileId]
> = [
  [1, 15, 6, 2, T.FLOOR_CARPET_NAVY],
  [8, 15, 6, 2, T.FLOOR_CARPET_NAVY],
  [15, 15, 6, 2, T.FLOOR_CARPET_NAVY],
  [1, 18, 6, 2, T.FLOOR_CARPET_NAVY],
  [15, 18, 6, 2, T.FLOOR_CARPET_NAVY],
];

/**
 * A furnishing: a single-tile object name or a `TILE_OBJECTS` object name at
 * its top-left cell. A stretchable object (`repeat`, such as the `rug` and the
 * `reception-counter`) also gives its size in Tiles; without one it is placed
 * at its template size.
 */
type Place =
  | readonly [name: string, col: number, row: number]
  | readonly [name: string, col: number, row: number, w: number, h: number];

/** Size in Tiles of a furnishing: its given size, its Multi_Tile_Object's template size, or 1×1. */
const sizeOf = (place: Place): { w: number; h: number } => {
  if (place.length === 5) return { w: place[3], h: place[4] };
  const obj = OBJECT_BY_NAME.get(place[0]);
  return obj ? objectSize(obj) : { w: 1, h: 1 };
};

/** Objects that block movement put the `collision` id under their objects-layer cells. */
const BLOCKING = new Set([
  'desk',
  'desk-dual',
  'desk-laptop',
  'coffee-table',
  'kitchen-counter',
  'reception-counter',
  'meeting-table',
  'meeting-table-long',
  'fridge',
  'coffee-machine',
  'sofa',
  'vending-machine',
  'ping-pong-table',
  'autumn-tree',
  'monstera',
  'potted-plant',
  'bookshelf',
  'whiteboard',
  'server-rack',
  'water-cooler',
  'cauldron-coffee-pot',
  'tombstone',
]);

const rowOf = (name: string, r: number, cols: readonly number[]): Place[] =>
  cols.map((c) => [name, c, r] as const);
const span = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Single-tile décor drawn in a left and a right version. */
const MIRROR_NAME: Readonly<Record<string, string>> = {
  'cobweb-tl': 'cobweb-tr',
  'cobweb-tr': 'cobweb-tl',
  'office-chair-left': 'office-chair-right',
  'office-chair-right': 'office-chair-left',
};

/**
 * Each place plus its mirror image across the vertical center line of the
 * Area, so a room's arrangement is symmetric by construction.
 */
function mirrored(areaName: string, places: readonly Place[]): Place[] {
  const a = ROOMS.find((r) => r.area.name === areaName)?.area;
  if (!a) throw new Error(`no Area named ${areaName}`);
  const out: Place[] = [];
  for (const p of places) {
    const [name, col, row] = p;
    const { w, h } = sizeOf(p);
    const mirrorCol = 2 * a.col + a.w - col - w;
    out.push(p);
    if (mirrorCol !== col) {
      const mirrorName = MIRROR_NAME[name] ?? name;
      out.push(p.length === 5 ? [mirrorName, mirrorCol, row, w, h] : [mirrorName, mirrorCol, row]);
    }
  }
  return out;
}

/**
 * A desk pod of 2 desks in a line (Req 6.17): a single-monitor or laptop desk
 * beside a dual-monitor desk, each with its office chair on the Tile directly
 * below the desk, under a monitor. The pod is 4 Tiles wide with its chairs on
 * the outer columns, so pods placed symmetrically stay symmetric.
 */
const pod = (first: 'desk' | 'desk-laptop', col: number, row: number): Place[] => [
  [first, col, row],
  ['desk-dual', col + 2, row],
  ['office-chair', col, row + 1],
  ['office-chair', col + 3, row + 1],
];

/**
 * A lounge seating group (Req 6.17), 5 Tiles wide: a sofa facing a coffee
 * table as wide as the sofa, an armchair at each side of the table, and a
 * 5×3 rug under the whole set (sofa, table, and both armchairs) with one row
 * of rug in front of the table.
 */
const loungeSet = (col: number, row: number): Place[] => [
  ['rug', col, row, 5, 3],
  ['sofa', col + 1, row],
  ['coffee-table', col + 1, row + 1],
  ['armchair', col, row + 1],
  ['armchair', col + 4, row + 1],
];

/**
 * A meeting table with office chairs evenly spaced on all four sides
 * (Req 6.17): one 6×2 `meeting-table-long` at (`col`, `row`), drawn as a
 * single object so it shows no seam, 4 chairs along each long side and 2 at
 * each end. Every chair faces the table: `office-chair-front` above it,
 * `office-chair` (back view) below it, `office-chair-right` on its left side,
 * and `office-chair-left` on its right side.
 */
const meetingGroup = (col: number, row: number): Place[] => [
  ['meeting-table-long', col, row],
  ...rowOf('office-chair-front', row - 1, [col + 1, col + 2, col + 3, col + 4]),
  ...rowOf('office-chair', row + 2, [col + 1, col + 2, col + 3, col + 4]),
  ['office-chair-right', col - 1, row],
  ['office-chair-right', col - 1, row + 1],
  ['office-chair-left', col + 6, row],
  ['office-chair-left', col + 6, row + 1],
];

/**
 * A lunch table in the Break Room: one 3×2 `meeting-table` with a chair at
 * the middle of each long side and one at each end, each facing the table
 * (see `meetingGroup`). `mirrored` swaps the left and right facings.
 */
const lunchTable = (col: number, row: number): Place[] => [
  ['meeting-table', col, row],
  ['office-chair-front', col + 1, row - 1],
  ['office-chair', col + 1, row + 2],
  ['office-chair-right', col - 1, row],
  ['office-chair-left', col + 3, row],
];

/**
 * Furniture and décor per Area; every cell of every placement must lie inside
 * that Area. Rooms are symmetric about their vertical center line where the
 * door positions allow, grid-aligned, with clear walkways of at least 1 Tile
 * between furniture groups and wider ones along each room's door axis.
 */
const FURNISHINGS: Readonly<Record<string, readonly Place[]>> = {
  // 16×10, center between columns 8 and 9; door at columns 8–9.
  'Séance Conference Room': [
    ...mirrored('Séance Conference Room', [
      ['cobweb-tl', 1, 2],
      ['bookshelf', 3, 2],
      ['potted-plant', 5, 2],
      ['candle', 7, 2],
      ['bookshelf', 1, 5],
      ['bookshelf', 1, 6],
      ['candle', 1, 8],
      ['potted-plant', 1, 11],
      ['jack-o-lantern', 7, 11],
      ['ghost-plush', 3, 10],
    ]),
    ['whiteboard', 8, 2], // the Chalkboard, centered on the back wall
    ...meetingGroup(6, 6),
  ],
  // 16×10, center between columns 25 and 26; door at columns 25–26.
  'The Library': [
    ...mirrored('The Library', [
      ['cobweb-tl', 18, 2],
      ...rowOf('bookshelf', 2, span(19, 25)),
      ...[4, 5, 6, 7, 8].map((r): Place => ['bookshelf', 18, r]),
      // a reading nook: two armchairs and a candle on a rug
      ['rug', 20, 8, 3, 2],
      ['armchair', 20, 8],
      ['candle', 21, 8],
      ['armchair', 22, 8],
      ['potted-plant', 18, 11],
      ['jack-o-lantern', 24, 11],
      ['bean-bag', 21, 11],
    ]),
    // a shared reading desk in the middle, a chair under each monitor
    ['desk-dual', 25, 5],
    ['office-chair', 25, 6],
    ['office-chair', 26, 6],
  ],
  // 8×10, center between columns 38 and 39; door at columns 38–39.
  'Focus Room': [
    ...mirrored('Focus Room', [
      ['potted-plant', 35, 2],
      ['bookshelf', 36, 2],
      ['armchair', 36, 8],
      ['monstera', 35, 7],
      ['potted-plant', 35, 11],
      ['jack-o-lantern', 37, 11],
    ]),
    ['desk', 38, 4],
    ['office-chair', 38, 5],
    ['candle', 38, 8],
    ['ghost-plush', 39, 8],
  ],
  // 15×10, center column 51; door at columns 50–52.
  'Crypt Server Room': [
    ...mirrored('Crypt Server Room', [
      ['cobweb-tl', 44, 2],
      ...[2, 5, 8].flatMap((r) => rowOf('server-rack', r, span(46, 49))),
      ['candle', 44, 11],
      ['jack-o-lantern', 49, 11],
    ]),
    ['ghost-plush', 51, 2],
  ],
  // 20×6, center between columns 10 and 11; doors at columns 8–9 (top),
  // 10–11 (bottom), and the Lobby doorway at the top right.
  'Open Office': [
    ...pod('desk', 2, 15),
    ...pod('desk-laptop', 9, 15),
    ...pod('desk-laptop', 16, 15),
    ...pod('desk-laptop', 2, 18),
    ...pod('desk', 16, 18),
    ...mirrored('Open Office', [
      ['water-cooler', 6, 14],
      ['potted-plant', 9, 19],
    ]),
    ['cobweb-tl', 1, 14],
    ['jack-o-lantern', 7, 14],
    ['jack-o-lantern', 10, 14],
  ],
  // 16×14, center between columns 29 and 30; front door at columns 28–31.
  Lobby: [
    ...mirrored('Lobby', [
      ['monstera', 23, 14],
      ['potted-plant', 28, 14],
      ['potted-plant', 25, 17],
      ['ghost-plush', 26, 19],
      ...loungeSet(23, 22),
      // a waiting area by the front door: a row of armchairs on a rug, a
      // candle beside them, and a monstera flanking the door
      ['rug', 23, 26, 4, 2],
      ...rowOf('armchair', 26, [23, 24, 25]),
      ['candle', 26, 26],
      ['jack-o-lantern', 26, 27],
      ['monstera', 27, 26],
      ['potted-plant', 22, 27],
    ]),
    // the front desk facing the front door: one seamless 6-Tile reception
    // counter, with the receptionists' chairs behind it facing the door
    ['reception-counter', 27, 17, 6, 1],
    ['office-chair-front', 28, 16],
    ['office-chair-front', 31, 16],
  ],
  // 20×6, center between columns 48 and 49; doors at the top left, columns
  // 50–52 (top), and 48–49 (bottom).
  'Break Room': [
    // the kitchen-counter run along the back wall
    ['vending-machine', 41, 14],
    ['fridge', 42, 14],
    ['coffee-machine', 43, 14],
    ['kitchen-counter', 44, 14],
    ['cauldron-coffee-pot', 47, 14],
    ['water-cooler', 48, 14],
    ['potted-plant', 49, 14],
    ['potted-plant', 53, 14],
    ['vending-machine', 54, 14],
    ['water-cooler', 55, 14],
    ['cobweb-tr', 58, 14],
    ...mirrored('Break Room', [...lunchTable(42, 17), ['potted-plant', 39, 19]]),
  ],
  // 20×6, center between columns 48 and 49; doors at columns 48–49 (top) and
  // the Lobby doorway at the top left.
  Lounge: [
    ...mirrored('Lounge', [
      ...loungeSet(41, 22),
      ['monstera', 40, 22],
      ['jack-o-lantern', 47, 22],
      ['bean-bag', 46, 25],
      // a conversation corner below each lounge set: two armchairs and a candle on a rug
      ['rug', 42, 26, 3, 2],
      ['armchair', 42, 26],
      ['candle', 43, 26],
      ['armchair', 44, 26],
      ['potted-plant', 39, 27],
    ]),
  ],
  // 20×6, center between columns 10 and 11; doors at columns 10–11 (top) and
  // the Lobby doorway at the top right.
  'Game Room': [
    ...mirrored('Game Room', [
      ['bookshelf', 3, 22], // board games
      ['bookshelf', 4, 22],
      ['vending-machine', 7, 22],
      ['jack-o-lantern', 9, 22],
      ['ping-pong-table', 3, 24],
      // a bean-bag corner on a rug beside each table
      ['rug', 7, 25, 3, 2],
      ['bean-bag', 7, 25],
      ['ghost-plush', 8, 25],
      ['bean-bag', 9, 25],
      ['bean-bag', 3, 27],
      ['bean-bag', 5, 27],
      ['potted-plant', 1, 27],
    ]),
    ['cobweb-tl', 1, 22],
  ],
  [SPAWN_AREA]: [
    ['jack-o-lantern', 27, 30],
    ['jack-o-lantern', 32, 30],
    ['autumn-tree', 3, 31],
    ['autumn-tree', 16, 32],
    ['autumn-tree', 40, 31],
    ['autumn-tree', 52, 33],
    ['autumn-tree', 22, 40],
    ['autumn-tree', 45, 40],
    ['autumn-tree', 55, 41],
    // graveyard (fenced in the left corner)
    ['candle', 1, 39],
    ['candle', 13, 39],
    ...rowOf('tombstone', 40, [2, 4, 10, 12]),
    ...rowOf('tombstone', 42, [2, 4, 10, 12]),
  ],
};

/** Open graves in the graveyard: floor Tiles with a Collision_Tile on them. */
const OPEN_GRAVES: ReadonlyArray<readonly [col: number, row: number]> = [
  [6, 41],
  [9, 43],
];

/** Graveyard fence: row 38 (gate at columns 7–8) and column 14 (rows 38–44). */
const GRAVEYARD = { right: 14, top: 38, gate: [7, 8] } as const;

/** Interactive_Objects (Req 6.6); each sits on a matching furniture Tile. */
export const OFFICE_OBJECTS: readonly MapObject[] = [
  {
    id: 'library-cursed-bookshelf',
    type: 'bookshelf',
    col: 22,
    row: 2,
    w: 1,
    h: 1,
    props: { url: 'https://en.wikipedia.org/wiki/Gothic_fiction' },
  },
  {
    id: 'library-kiro-bookshelf',
    type: 'bookshelf',
    col: 29,
    row: 2,
    w: 1,
    h: 1,
    props: { url: 'https://kiro.dev' },
  },
  // The Chalkboard covers both parts of the 2×1 `whiteboard` Multi_Tile_Object.
  { id: 'seance-chalkboard', type: 'chalkboard', col: 8, row: 2, w: 2, h: 1, props: {} },
];

class LayerGrid {
  readonly layers: Record<LayerName, number[]>;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.layers = Object.fromEntries(
      LAYER_NAMES.map((ln) => [ln, new Array<number>(width * height).fill(0)]),
    ) as Record<LayerName, number[]>;
  }
  inBounds(col: number, r: number): boolean {
    return col >= 0 && r >= 0 && col < this.width && r < this.height;
  }
  set(layer: LayerName, col: number, r: number, id: number): void {
    if (!this.inBounds(col, r)) {
      throw new Error(`tile (${col},${r}) is outside the ${this.width}x${this.height} map`);
    }
    this.layers[layer][r * this.width + col] = id;
  }
  get(layer: LayerName, col: number, r: number): number {
    return this.inBounds(col, r) ? (this.layers[layer][r * this.width + col] ?? 0) : 0;
  }
  fill(layer: LayerName, col: number, r: number, w: number, h: number, id: number): void {
    for (let y = r; y < r + h; y++) for (let x = col; x < col + w; x++) this.set(layer, x, y, id);
  }
  walkable(col: number, r: number): boolean {
    return this.inBounds(col, r) && this.get('walls', col, r) === 0;
  }
}

const WALL_TOPS = new Set<number>([T.WALL_LIGHT_TOP, T.WALL_ACCENT_TOP]);
const WALL_DECOR = new Set<number>([T.WALL_PICTURE, T.WALL_POSTER, T.WALL_CLOCK, T.WALL_BANNER]);
const WALL_FACES = new Set<number>([T.WALL_LIGHT_FACE, T.WALL_ACCENT_FACE, ...WALL_DECOR]);

const inArea = (a: Area, col: number, r: number): boolean =>
  col >= a.col && col < a.col + a.w && r >= a.row && r < a.row + a.h;

/** Cells of one placement: `[layer, col, row, tile id]` for each part. */
function placementCells(place: Place): Array<readonly [LayerName, number, number, TileId]> {
  const [name, col, r] = place;
  const obj = OBJECT_BY_NAME.get(name);
  if (!obj) {
    if (place.length === 5) throw new Error(`single-tile ${name} cannot be sized`);
    return [['objects', col, r, idOf(name)]];
  }
  const { w, h } = sizeOf(place);
  return sizedParts(obj, w, h).map((p) => [p.layer, col + p.dx, r + p.dy, idOf(p.tile)] as const);
}

/** Floor cells just inside each doorway, kept free so doorways never get blocked. */
function doorApproaches(): Set<number> {
  const out = new Set<number>();
  for (const d of DOORS) {
    const [dc, dr] = d.axis === 'v' ? [0, 1] : [1, 0];
    for (let r = d.row - dr; r < d.row + d.h + dr; r++) {
      for (let c = d.col - dc; c < d.col + d.w + dc; c++) out.add(r * MAP_WIDTH + c);
    }
  }
  return out;
}

/** Throws unless the building follows the 2-Tile wall rule (Req 6.12). */
function checkWalls(g: LayerGrid): void {
  for (let r = 0; r <= BUILDING_FRONT_FACE; r++) {
    for (let c = 0; c < MAP_WIDTH; c++) {
      const id = g.get('walls', c, r);
      const isWall = WALL_TOPS.has(id) || WALL_FACES.has(id);
      if (isWall && g.walkable(c, r + 1) && !WALL_FACES.has(id)) {
        throw new Error(`wall (${c},${r}) has floor below but is not a front face`);
      }
      if (WALL_FACES.has(id) && !WALL_TOPS.has(g.get('walls', c, r - 1))) {
        throw new Error(`wall face (${c},${r}) has no wall top above it`);
      }
    }
  }
}

/** Throws unless every walkable Tile is reachable from the Spawn_Area (Req 6.8). */
function checkReachable(g: LayerGrid, spawn: Area): void {
  const seen = new Set<number>();
  const queue: number[] = [];
  for (let r = spawn.row; r < spawn.row + spawn.h; r++) {
    for (let c = spawn.col; c < spawn.col + spawn.w; c++) {
      if (g.walkable(c, r)) {
        seen.add(r * MAP_WIDTH + c);
        queue.push(r * MAP_WIDTH + c);
      }
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i] as number;
    const c = k % MAP_WIDTH;
    const r = (k - c) / MAP_WIDTH;
    for (const [nc, nr] of [
      [c + 1, r],
      [c - 1, r],
      [c, r + 1],
      [c, r - 1],
    ] as const) {
      const nk = nr * MAP_WIDTH + nc;
      if (g.walkable(nc, nr) && !seen.has(nk)) {
        seen.add(nk);
        queue.push(nk);
      }
    }
  }
  for (let r = 0; r < MAP_HEIGHT; r++) {
    for (let c = 0; c < MAP_WIDTH; c++) {
      if (g.walkable(c, r) && !seen.has(r * MAP_WIDTH + c)) {
        throw new Error(`walkable tile (${c},${r}) is not reachable from the ${spawn.name}`);
      }
    }
  }
}

/** Builds the Hollowmere Office Template. `rng` only scatters pumpkins, fog, and dust. */
export function buildOfficeMap(rng: Rng): GameMap {
  const g = new LayerGrid(MAP_WIDTH, MAP_HEIGHT);
  const W = MAP_WIDTH;
  const spawn = ROOMS[0]?.area;
  if (!spawn) throw new Error('no Spawn_Area');

  // Courtyard ground and the outer iron fence.
  const yardTop = BUILDING_FRONT_FACE + 1;
  g.fill('floor', 0, yardTop, W, FENCE_ROW - yardTop + 1, T.GRASS);
  g.fill('walls', 0, FENCE_ROW, W, 1, T.IRON_FENCE);
  g.fill('walls', 0, yardTop, 1, FENCE_ROW - yardTop, T.IRON_FENCE);
  g.fill('walls', W - 1, yardTop, 1, FENCE_ROW - yardTop, T.IRON_FENCE);

  // Building shell: solid wall tops, then rooms and doorways carved out.
  g.fill('walls', 0, 0, W, BUILDING_FRONT_FACE + 1, T.WALL_LIGHT_TOP);
  for (const { area, floor } of ROOMS) {
    if (area.type === 'spawn') continue;
    g.fill('walls', area.col, area.row, area.w, area.h, 0);
    g.fill('floor', area.col, area.row, area.w, area.h, floor);
  }
  for (const d of DOORS) {
    g.fill('walls', d.col, d.row, d.w, d.h, 0);
    g.fill('floor', d.col, d.row, d.w, d.h, d.floor);
  }

  // Three-quarter view: a wall Tile with floor directly below shows its front face,
  // so every camera-facing wall is a top above a face (Req 6.12).
  for (let r = 0; r <= BUILDING_FRONT_FACE; r++) {
    for (let c = 0; c < W; c++) {
      if (g.get('walls', c, r) === T.WALL_LIGHT_TOP && g.walkable(c, r + 1)) {
        g.set('walls', c, r, T.WALL_LIGHT_FACE);
      }
    }
  }
  // A 1-Tile-wide vertical wall (open on its left and right, the map edge counting
  // as open) uses the wall-side Tile, so the column shows no horizontal banding.
  // The cell above a front face stays a wall top.
  const openBeside = (c: number, r: number): boolean => !g.inBounds(c, r) || g.walkable(c, r);
  for (let r = 0; r <= BUILDING_FRONT_FACE; r++) {
    for (let c = 0; c < W; c++) {
      if (
        g.get('walls', c, r) === T.WALL_LIGHT_TOP &&
        openBeside(c - 1, r) &&
        openBeside(c + 1, r) &&
        !WALL_FACES.has(g.get('walls', c, r + 1))
      ) {
        g.set('walls', c, r, T.WALL_LIGHT_SIDE);
      }
    }
  }
  // One wall material (light) everywhere, so no wall run changes material.
  for (const [c, r, id] of WALL_DECOR_PLACES) {
    if (g.get('walls', c, r) !== T.WALL_LIGHT_FACE) {
      throw new Error(`wall décor (${c},${r}) is not on a light wall face`);
    }
    g.set('walls', c, r, id);
  }
  checkWalls(g);

  // Carpet patches under the desk pods.
  for (const [c, r, w, h, floor] of FLOOR_PATCHES) g.fill('floor', c, r, w, h, floor);

  // Above-avatar accents: string lights along the Lobby, Lounge, and front walls,
  // and the awning over the front door.
  const stringLightRows: ReadonlyArray<readonly [row: number, from: number, to: number]> = [
    [13, 23, 36],
    [21, 38, 58],
    [BUILDING_FRONT_FACE, 20, 39],
  ];
  for (const [r, from, to] of stringLightRows) {
    for (let c = from; c <= to; c++) {
      // plain faces only, so the lights never hang over a picture or banner
      const id = g.get('walls', c, r);
      if (WALL_FACES.has(id) && !WALL_DECOR.has(id)) g.set('aboveAvatar', c, r, T.STRING_LIGHTS);
    }
  }
  const frontDoor = DOORS[DOORS.length - 1] as Door;
  for (let c = frontDoor.col; c < frontDoor.col + frontDoor.w; c++) {
    g.set('aboveAvatar', c, BUILDING_FRONT_FACE, T.AWNING);
  }

  // Pumpkin Patch paths: from the front door to the fence, a cross path, and the graveyard gate.
  g.fill('floor', 28, yardTop, 4, 2, T.DIRT_PATH);
  g.fill('floor', 29, yardTop, 2, FENCE_ROW - yardTop, T.DIRT_PATH);
  g.fill('floor', 5, 36, 50, 1, T.DIRT_PATH);
  g.fill('floor', GRAVEYARD.gate[0], 37, 2, 1, T.DIRT_PATH);

  // Graveyard fence with a 2-Tile gate.
  for (let c = 1; c <= GRAVEYARD.right; c++) {
    if (!(GRAVEYARD.gate as readonly number[]).includes(c)) {
      g.set('walls', c, GRAVEYARD.top, T.IRON_FENCE);
    }
  }
  g.fill('walls', GRAVEYARD.right, GRAVEYARD.top, 1, FENCE_ROW - GRAVEYARD.top, T.IRON_FENCE);
  for (const [c, r] of OPEN_GRAVES) {
    g.set('floor', c, r, T.OPEN_GRAVE);
    g.set('walls', c, r, T.COLLISION);
  }

  // Furniture and décor, each inside its own Area and clear of doorways.
  const keepClear = doorApproaches();
  const rugCells = new Set<number>();
  const areaByName = new Map(ROOMS.map((r) => [r.area.name, r.area]));
  for (const [areaName, places] of Object.entries(FURNISHINGS)) {
    const area = areaByName.get(areaName);
    if (!area) throw new Error(`furnishings for unknown Area ${areaName}`);
    for (const place of places) {
      const blocks = BLOCKING.has(place[0]);
      for (const [layer, c, r, id] of placementCells(place)) {
        const where = `${place[0]} at (${c},${r})`;
        if (!inArea(area, c, r)) throw new Error(`${where} is outside ${areaName}`);
        if (!g.walkable(c, r)) throw new Error(`${where} is not on open floor`);
        if (keepClear.has(r * W + c)) throw new Error(`${where} blocks a doorway`);
        // Floor-layer parts (rugs) replace the room floor; furniture then sits on top.
        const taken = layer === 'floor' ? rugCells.has(r * W + c) : g.get(layer, c, r) !== 0;
        if (taken) throw new Error(`${where} overlaps another object`);
        if (layer === 'floor') rugCells.add(r * W + c);
        g.set(layer, c, r, id);
      }
      if (blocks) {
        for (const [layer, c, r] of placementCells(place)) {
          if (layer === 'objects') g.set('walls', c, r, T.COLLISION);
        }
      }
    }
  }

  // Scattered pumpkins on open grass, denser in the patch right of the front path.
  for (let r = yardTop; r < FENCE_ROW; r++) {
    for (let c = 1; c < W - 1; c++) {
      const open =
        g.get('floor', c, r) === T.GRASS &&
        g.walkable(c, r) &&
        g.get('objects', c, r) === 0 &&
        g.get('aboveAvatar', c, r) === 0 &&
        !keepClear.has(r * W + c);
      if (!open) continue;
      const inPatch = c >= 34 && c <= 50 && r >= 38 && r <= 43;
      if (rng.chance(inPatch ? 0.3 : 0.03)) g.set('objects', c, r, T.PUMPKIN);
    }
  }

  // Grass variants so the Pumpkin Patch lawn does not repeat; every variant
  // shares the base grass edges, so they join without a seam.
  for (let r = yardTop; r < FENCE_ROW; r++) {
    for (let c = 1; c < W - 1; c++) {
      if (g.get('floor', c, r) !== T.GRASS) continue;
      const v = rng.next();
      if (v < 0.25) g.set('floor', c, r, T.GRASS_TUFTS);
      else if (v < 0.33) g.set('floor', c, r, T.GRASS_LEAVES);
    }
  }

  // Effects: a few soft wisps of low fog in the graveyard (never two side by
  // side, so the fog never reads as blocks), dust in The Library and the Crypt.
  for (let r = GRAVEYARD.top + 1; r < FENCE_ROW; r++) {
    for (let c = 1; c < GRAVEYARD.right; c++) {
      const besideFog = g.get('effects', c - 1, r) !== 0 || g.get('effects', c, r - 1) !== 0;
      if (!besideFog && rng.chance(0.18)) g.set('effects', c, r, T.FOG);
    }
  }
  for (const name of ['The Library', 'Crypt Server Room']) {
    const a = areaByName.get(name) as Area;
    for (let r = a.row; r < a.row + a.h; r++) {
      for (let c = a.col; c < a.col + a.w; c++) if (rng.chance(0.1)) g.set('effects', c, r, T.DUST);
    }
  }

  // Interactive_Objects sit on their Tile, inside their Area, next to open floor (Req 6.6, 6.7).
  for (const o of OFFICE_OBJECTS) {
    const expected = o.type === 'bookshelf' ? T.BOOKSHELF : T.WHITEBOARD_LEFT;
    if (g.get('objects', o.col, o.row) !== expected) {
      throw new Error(`MapObject ${o.id} is not on a ${o.type} Tile`);
    }
    const near = [
      [o.col + 1, o.row],
      [o.col - 1, o.row],
      [o.col, o.row + 1],
      [o.col, o.row - 1],
    ].some(([c, r]) => g.walkable(c as number, r as number));
    if (!near) throw new Error(`MapObject ${o.id} has no walkable Tile next to it`);
  }

  checkReachable(g, spawn);

  return {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    tileSize: 32,
    layers: g.layers,
    objects: OFFICE_OBJECTS.map((o) => ({ ...o, props: { ...o.props } })),
    areas: ROOMS.map((r) => ({ ...r.area })),
  };
}

export const officeMapGenerator: AssetGenerator = {
  name: 'office-map',
  run(ctx) {
    ctx.writeMapFile(OFFICE_MAP_FILE, buildOfficeMap(ctx.rng));
    ctx.writeJson(TILE_INDEX_FILE, { tileSize: 32, tiles: OFFICE_TILES, objects: TILE_OBJECTS });
  },
};
