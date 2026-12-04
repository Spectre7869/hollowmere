import { describe, expect, it } from 'vitest';
import {
  LAYER_NAMES,
  SPAWN_AREA_NAME,
  isWalkable,
  parseMapFile,
  printMapFile,
  type Area,
  type GameMap,
  type LayerName,
} from '@hollowmere/shared';
import { captureGenerator } from '../capture';
import { createRng } from '../rng';
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  OFFICE_MAP_FILE,
  TILE_INDEX_FILE,
  buildOfficeMap,
  officeMapGenerator,
} from './office-map';
import { TILE_OBJECTS, sizedParts } from './tiles';

interface IndexEntry {
  id: number;
  name: string;
  image: string | null;
}
interface TileIndex {
  tileSize: number;
  tiles: IndexEntry[];
  objects: typeof TILE_OBJECTS;
}

const captured = await captureGenerator(officeMapGenerator);
const mapText = captured.maps.get(OFFICE_MAP_FILE) as string;
const index = captured.json.get(TILE_INDEX_FILE) as TileIndex;
const parsed = parseMapFile(mapText, OFFICE_MAP_FILE);
if (!parsed.ok) throw new Error(`${parsed.error.field}: ${parsed.error.message}`);
const map: GameMap = parsed.value;

const nameById = new Map(index.tiles.map((t) => [t.id, t.name]));
const tileAt = (layer: LayerName, col: number, row: number): string | undefined => {
  if (col < 0 || row < 0 || col >= map.width || row >= map.height) return undefined;
  return nameById.get(map.layers[layer][row * map.width + col] ?? 0);
};
const walkable = (col: number, row: number): boolean => isWalkable(map, { col, row });
const inArea = (a: Area, col: number, row: number): boolean =>
  col >= a.col && col < a.col + a.w && row >= a.row && row < a.row + a.h;

/** Every placed cell as `[layer, col, row, tile name]`. */
const cells: Array<readonly [LayerName, number, number, string]> = [];
for (const layer of LAYER_NAMES) {
  for (let row = 0; row < map.height; row++) {
    for (let col = 0; col < map.width; col++) {
      const name = tileAt(layer, col, row);
      if (name !== undefined) cells.push([layer, col, row, name]);
    }
  }
}
const placedNames = new Set(cells.map((c) => c[3]));

const spawnArea = map.areas.find((a) => a.name === SPAWN_AREA_NAME) as Area;
const areaNamed = (name: string): Area => map.areas.find((a) => a.name === name) as Area;

const DECOR_TILES = new Set(['wall-picture', 'wall-poster', 'wall-clock', 'wall-banner']);
const isDesk = (n: string | undefined): boolean => !!n && /^desk-.*(left|right)$/.test(n);
const isMeetingTable = (n: string | undefined): boolean => !!n && n.startsWith('meeting-table-');
const CHAIR_FACINGS = [
  'office-chair',
  'office-chair-front',
  'office-chair-left',
  'office-chair-right',
];
const isChair = (n: string | undefined): boolean => !!n && CHAIR_FACINGS.includes(n);
const isRugOrCarpet = (n: string | undefined): boolean =>
  !!n && (n.startsWith('rug-') || n.startsWith('floor-carpet-'));
const objectsNamed = (match: (n: string) => boolean): Array<readonly [number, number, string]> =>
  cells.filter(([l, , , n]) => l === 'objects' && match(n)).map(([, c, r, n]) => [c, r, n]);

describe('office map generator', () => {
  it('writes a Map_File that parses and prints back byte-identically (Req 7)', () => {
    expect(captured.maps.has(OFFICE_MAP_FILE)).toBe(true);
    expect(printMapFile(map)).toBe(mapText);
    expect(map.width).toBe(MAP_WIDTH);
    expect(map.height).toBe(MAP_HEIGHT);
    expect(map.tileSize).toBe(32);
    expect(index.tileSize).toBe(32);
  });

  it('is deterministic for a seed', async () => {
    for (const seed of ['office-map', 'other', 7]) {
      expect(printMapFile(buildOfficeMap(createRng(seed)))).toBe(
        printMapFile(buildOfficeMap(createRng(seed))),
      );
    }
    const again = await captureGenerator(officeMapGenerator);
    expect(again.maps.get(OFFICE_MAP_FILE)).toBe(mapText);
    expect(again.json.get(TILE_INDEX_FILE)).toEqual(index);
  });

  it('uses only tile ids from the tile index, with unique ids and names', () => {
    expect(new Set(index.tiles.map((t) => t.id)).size).toBe(index.tiles.length);
    expect(new Set(index.tiles.map((t) => t.name)).size).toBe(index.tiles.length);
    expect(index.tiles.some((t) => t.id === 0)).toBe(false);
    for (const layer of LAYER_NAMES) {
      for (const id of map.layers[layer]) {
        if (id !== 0) expect(nameById.has(id), `${layer} id ${id}`).toBe(true);
      }
    }
  });

  it('records the Multi_Tile_Object table from TILE_OBJECTS in the tile index (Req 29.15)', () => {
    expect(index.objects).toEqual(JSON.parse(JSON.stringify(TILE_OBJECTS)));
  });

  it('has exactly the 10 named Areas, 4 Private_Areas, and one spawn Area (Req 6.3, 6.4)', () => {
    const byName = new Map(map.areas.map((a) => [a.name, a.type]));
    expect(map.areas).toHaveLength(10);
    expect(byName.size).toBe(10);
    expect(Object.fromEntries(byName)).toEqual({
      'Pumpkin Patch': 'spawn',
      Lobby: 'public',
      'Open Office': 'public',
      'Break Room': 'public',
      Lounge: 'public',
      'Game Room': 'public',
      'Séance Conference Room': 'private',
      'The Library': 'private',
      'Focus Room': 'private',
      'Crypt Server Room': 'private',
    });
  });

  it('has disjoint in-bounds Area rectangles, each with a walkable Tile (Req 6.5)', () => {
    for (const [i, a] of map.areas.entries()) {
      expect(a.col >= 0 && a.row >= 0, a.name).toBe(true);
      expect(a.col + a.w <= map.width && a.row + a.h <= map.height, a.name).toBe(true);
      for (const b of map.areas.slice(i + 1)) {
        const overlap =
          a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;
        expect(overlap, `${a.name} overlaps ${b.name}`).toBe(false);
      }
      let open = false;
      for (let row = a.row; row < a.row + a.h && !open; row++) {
        for (let col = a.col; col < a.col + a.w && !open; col++) open = walkable(col, row);
      }
      expect(open, `${a.name} has a walkable Tile`).toBe(true);
    }
  });

  it('has an https Cursed_Bookshelf and a Chalkboard, each next to a walkable Tile (Req 6.6, 6.7)', () => {
    const shelves = map.objects.filter((o) => o.type === 'bookshelf');
    expect(shelves.some((o) => new URL(o.props.url ?? '').protocol === 'https:')).toBe(true);
    for (const o of shelves) expect(new URL(o.props.url ?? '').protocol, o.id).toBe('https:');
    expect(map.objects.some((o) => o.type === 'chalkboard')).toBe(true);

    for (const o of map.objects) {
      let near = false;
      for (let row = o.row - 1; row <= o.row + o.h; row++) {
        for (let col = o.col - 1; col <= o.col + o.w; col++) {
          const onObject = col >= o.col && col < o.col + o.w && row >= o.row && row < o.row + o.h;
          if (!onObject && walkable(col, row)) near = true;
        }
      }
      expect(near, `${o.id} has a walkable Tile within 1 Tile`).toBe(true);
      const expected = o.type === 'bookshelf' ? 'bookshelf' : 'whiteboard-left';
      expect(tileAt('objects', o.col, o.row), `${o.id} sits on its furniture`).toBe(expected);
    }
  });

  it('connects every walkable Tile to the Pumpkin Patch (Req 6.8)', () => {
    const seen = new Set<number>();
    const queue: Array<readonly [number, number]> = [];
    for (let row = spawnArea.row; row < spawnArea.row + spawnArea.h; row++) {
      for (let col = spawnArea.col; col < spawnArea.col + spawnArea.w; col++) {
        if (walkable(col, row)) {
          seen.add(row * map.width + col);
          queue.push([col, row]);
        }
      }
    }
    for (let i = 0; i < queue.length; i++) {
      const [col, row] = queue[i] as readonly [number, number];
      for (const [nc, nr] of [
        [col + 1, row],
        [col - 1, row],
        [col, row + 1],
        [col, row - 1],
      ] as const) {
        const k = nr * map.width + nc;
        if (walkable(nc, nr) && !seen.has(k)) {
          seen.add(k);
          queue.push([nc, nr]);
        }
      }
    }
    const unreachable: string[] = [];
    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        if (walkable(col, row) && !seen.has(row * map.width + col)) {
          unreachable.push(`(${col},${row})`);
        }
      }
    }
    expect(unreachable).toEqual([]);
  });

  it('draws every building wall with floor below as a front face under a wall top (Req 6.12)', () => {
    const isTop = (n: string | undefined): boolean => !!n && /^wall-.*-top$/.test(n);
    const DECOR = new Set(['wall-picture', 'wall-poster', 'wall-clock', 'wall-banner']);
    const isFace = (n: string | undefined): boolean =>
      !!n && n.startsWith('wall-') && !isTop(n) && (n.endsWith('-face') || DECOR.has(n));
    expect(index.tiles.some((t) => isTop(t.name))).toBe(true);
    expect(index.tiles.filter((t) => /window/.test(t.name))).toEqual([]);

    let checked = 0;
    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        const name = tileAt('walls', col, row);
        if (!name?.startsWith('wall-')) continue;
        // Both wall Tiles are Collision_Tiles: any non-zero walls id blocks movement.
        expect(walkable(col, row)).toBe(false);
        if (walkable(col, row + 1)) {
          checked++;
          expect(isFace(name), `wall (${col},${row}) above floor is ${name}`).toBe(true);
        }
        if (isFace(name)) {
          const above = tileAt('walls', col, row - 1);
          expect(isTop(above), `face (${col},${row}) has ${above ?? 'nothing'} above`).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('places every required furniture and décor object (Req 6.13, 6.14)', () => {
    const required: Record<string, (n: string) => boolean> = {
      'desk with monitor': (n) => n.startsWith('desk-'),
      'office chair': (n) => n === 'office-chair',
      sofa: (n) => n.startsWith('sofa-'),
      'bean bag': (n) => n === 'bean-bag',
      'potted plant': (n) => n === 'potted-plant',
      monstera: (n) => n.startsWith('monstera-'),
      'water cooler': (n) => n === 'water-cooler',
      'vending machine': (n) => n.startsWith('vending-machine-'),
      'ping-pong table': (n) => n.startsWith('ping-pong-table-'),
      bookshelf: (n) => n === 'bookshelf',
      whiteboard: (n) => n.startsWith('whiteboard-'),
      armchair: (n) => n === 'armchair',
      'coffee table': (n) => n.startsWith('coffee-table-'),
      rug: (n) => n.startsWith('rug-'),
      'meeting table': (n) => n.startsWith('meeting-table-'),
      'kitchen counter': (n) => n.startsWith('kitchen-counter-'),
      fridge: (n) => n === 'fridge',
      'coffee machine': (n) => n === 'coffee-machine',
      'wall décor': (n) => DECOR_TILES.has(n),
      "jack-o'-lantern": (n) => n === 'jack-o-lantern',
      cobweb: (n) => n.startsWith('cobweb-'),
      'string lights': (n) => n === 'string-lights',
      candle: (n) => n === 'candle',
      'cauldron coffee pot': (n) => n === 'cauldron-coffee-pot',
      'ghost plush': (n) => n === 'ghost-plush',
      tombstone: (n) => n === 'tombstone',
      'autumn tree': (n) => n.startsWith('autumn-tree-'),
    };
    const missing = Object.entries(required)
      .filter(([, match]) => ![...placedNames].some(match))
      .map(([label]) => label);
    expect(missing).toEqual([]);
  });

  it('keeps every tombstone and autumn tree inside the Pumpkin Patch (Req 6.14)', () => {
    const outside = cells
      .filter(([, , , n]) => n === 'tombstone' || n.startsWith('autumn-tree-'))
      .filter(([, col, row]) => !inArea(spawnArea, col, row))
      .map(([layer, col, row, n]) => `${n} on ${layer} at (${col},${row})`);
    expect(cells.some(([, , , n]) => n === 'tombstone')).toBe(true);
    expect(outside).toEqual([]);
  });

  it('places every Multi_Tile_Object part with all its siblings at their offsets and layers (Req 6.15)', () => {
    // The required Multi_Tile_Objects exist only as parts.
    for (const object of [
      'desk',
      'sofa',
      'vending-machine',
      'ping-pong-table',
      'autumn-tree',
      'whiteboard',
      'meeting-table',
      'rug',
      'coffee-table',
      'kitchen-counter',
    ]) {
      expect(
        index.objects.some((o) => o.object === object),
        object,
      ).toBe(true);
      expect(
        index.tiles.some((t) => t.name === object),
        `single-tile ${object}`,
      ).toBe(false);
    }
    const problems: string[] = [];
    let placedParts = 0;
    // Stretchable objects (rug, reception counter) are checked by their own test below.
    for (const obj of index.objects.filter((o) => !o.repeat)) {
      for (const p of obj.parts) {
        for (const [layer, col, row, name] of cells) {
          if (name !== p.tile) continue;
          placedParts++;
          if (layer !== p.layer) problems.push(`${name} at (${col},${row}) is on ${layer}`);
          const ox = col - p.dx;
          const oy = row - p.dy;
          for (const s of obj.parts) {
            const got = tileAt(s.layer, ox + s.dx, oy + s.dy);
            if (got !== s.tile) {
              problems.push(
                `${name} at (${col},${row}) needs ${s.tile} on ${s.layer} at ` +
                  `(${ox + s.dx},${oy + s.dy}), found ${got ?? 'nothing'}`,
              );
            }
          }
        }
      }
    }
    expect(placedParts).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });

  it('places each stretchable object as a full rectangle of corner, edge, and middle parts (Req 6.15)', () => {
    const problems: string[] = [];
    const sizes: Record<string, string[]> = {};
    for (const obj of index.objects.filter((o) => o.repeat)) {
      const layer = obj.parts[0]?.layer as LayerName;
      const names = new Set(obj.parts.map((p) => p.tile));
      const own = (c: number, r: number): boolean => names.has(tileAt(layer, c, r) ?? '');
      const seen = new Set<number>();
      sizes[obj.object] = [];
      for (const [l, col, row, name] of cells) {
        if (l !== layer || !names.has(name) || seen.has(row * map.width + col)) continue;
        // One placed object: the 4-connected run of its parts from this cell.
        const group: Array<readonly [number, number]> = [[col, row]];
        seen.add(row * map.width + col);
        for (let i = 0; i < group.length; i++) {
          const [c, r] = group[i] as readonly [number, number];
          for (const [nc, nr] of [
            [c + 1, r],
            [c - 1, r],
            [c, r + 1],
            [c, r - 1],
          ] as const) {
            const k = nr * map.width + nc;
            if (own(nc, nr) && !seen.has(k)) {
              seen.add(k);
              group.push([nc, nr]);
            }
          }
        }
        const left = Math.min(...group.map(([c]) => c));
        const top = Math.min(...group.map(([, r]) => r));
        const w = Math.max(...group.map(([c]) => c)) - left + 1;
        const h = Math.max(...group.map(([, r]) => r)) - top + 1;
        const at = `${obj.object} at (${left},${top}) ${w}x${h}`;
        sizes[obj.object]?.push(`${w}x${h}`);
        if (group.length !== w * h) problems.push(`${at} is not a full rectangle`);
        let expected: ReturnType<typeof sizedParts> = [];
        try {
          expected = sizedParts(obj, w, h);
        } catch {
          problems.push(`${at} has an invalid size`);
        }
        for (const p of expected) {
          const got = tileAt(layer, left + p.dx, top + p.dy);
          if (got !== p.tile)
            problems.push(`${at} needs ${p.tile} at +(${p.dx},${p.dy}), has ${got}`);
        }
      }
    }
    expect(problems).toEqual([]);
    // Lounge rugs are 5×3 under each lounge set; nooks and corners 3×2; one 6-Tile front desk.
    expect(sizes['rug']?.filter((s) => s === '5x3')).toHaveLength(4);
    expect(sizes['reception-counter']).toEqual(['6x1']);
  });

  it('builds the Lobby front desk from one seamless reception counter facing the front door', () => {
    const lobby = areaNamed('Lobby');
    const counter = objectsNamed((n) => n.startsWith('reception-counter-'));
    expect(counter.map(([, , n]) => n)).toEqual([
      'reception-counter-left',
      ...new Array<string>(4).fill('reception-counter-mid'),
      'reception-counter-right',
    ]);
    for (const [c, r] of counter) {
      expect(inArea(lobby, c, r), `counter (${c},${r}) in the Lobby`).toBe(true);
      expect(walkable(c, r), `counter (${c},${r}) blocks`).toBe(false);
    }
    // Centered on the Lobby, so it faces the front door, with no desks left in the Lobby.
    const cols = counter.map(([c]) => c);
    expect(Math.min(...cols) + Math.max(...cols)).toBe(2 * lobby.col + lobby.w - 1);
    expect(objectsNamed(isDesk).filter(([c, r]) => inArea(lobby, c, r))).toEqual([]);
    // The receptionists sit behind it, facing the door.
    const [, row] = counter[0] as readonly [number, number, string];
    const behind = objectsNamed(isChair).filter(([c, r]) => r === row - 1 && cols.includes(c));
    expect(behind.length).toBe(2);
    for (const [, , n] of behind) expect(n).toBe('office-chair-front');
  });

  it('furnishes the lower Lobby symmetrically, keeping a clear walkway from the front door to the front desk (Req 6.17)', () => {
    const lobby = areaNamed('Lobby');
    const bottom = lobby.row + lobby.h - 1;
    const lower = cells.filter(
      ([l, c, r]) => l === 'objects' && inArea(lobby, c, r) && r >= bottom - 2,
    );
    const center = 2 * lobby.col + lobby.w - 1;
    const half = (left: boolean): number =>
      lower.filter(([, c]) => (left ? 2 * c < center : 2 * c > center)).length;
    expect(half(true)).toBeGreaterThanOrEqual(4);
    expect(half(false)).toBe(half(true));
    expect(lower.some(([, , , n]) => n === 'armchair')).toBe(true);
    // A walkway at least 2 Tiles wide (the two center columns) from the door up to the counter.
    const counterRow = objectsNamed((n) => n.startsWith('reception-counter-'))[0]?.[1] as number;
    for (let r = counterRow + 1; r <= bottom; r++) {
      for (const c of [center / 2 - 0.5, center / 2 + 0.5]) {
        expect(walkable(c, r), `walkway (${c},${r})`).toBe(true);
        expect(tileAt('floor', c, r), `walkway floor (${c},${r})`).toBe('floor-brick-bond');
      }
    }
  });

  it('puts every office chair below a desk, behind the reception counter, or beside a meeting table (Req 6.17)', () => {
    const chairs = objectsNamed(isChair);
    expect(chairs.length).toBeGreaterThan(0);
    const stray = chairs
      .filter(([c, r]) => !isDesk(tileAt('objects', c, r - 1)))
      .filter(
        ([c, r, n]) =>
          !(
            n === 'office-chair-front' &&
            !!tileAt('objects', c, r + 1)?.startsWith('reception-counter-')
          ),
      )
      .filter(
        ([c, r]) =>
          ![
            [c, r - 1],
            [c, r + 1],
            [c - 1, r],
            [c + 1, r],
          ].some(([nc, nr]) => isMeetingTable(tileAt('objects', nc as number, nr as number))),
      )
      .map(([c, r]) => `(${c},${r})`);
    expect(stray).toEqual([]);
    // Desks block movement; the chairs below them are walkable seats.
    for (const [c, r] of objectsNamed(isDesk))
      expect(walkable(c, r), `desk (${c},${r})`).toBe(false);
    for (const [c, r] of chairs) expect(walkable(c, r), `chair (${c},${r})`).toBe(true);
  });

  it('puts every Open Office desk on a carpet patch, each desk with a chair below it (Req 6.17)', () => {
    const office = areaNamed('Open Office');
    const desks = objectsNamed(isDesk).filter(([c, r]) => inArea(office, c, r));
    expect(desks.length).toBeGreaterThanOrEqual(8);
    const offCarpet = desks
      .filter(([c, r]) => !isRugOrCarpet(tileAt('floor', c, r)))
      .map(([c, r]) => `(${c},${r})`);
    expect(offCarpet).toEqual([]);
    // Each 2-Tile desk (found by its left part) has a chair under one of its parts.
    const chairless = desks
      .filter(([, , n]) => n.endsWith('-left'))
      .filter(([c, r]) => ![c, c + 1].some((x) => tileAt('objects', x, r + 1) === 'office-chair'))
      .map(([c, r]) => `(${c},${r})`);
    expect(chairless).toEqual([]);
  });

  it('seats the Séance meeting table with chairs on all four sides (Req 6.17)', () => {
    const seance = areaNamed('Séance Conference Room');
    const table = objectsNamed(isMeetingTable).filter(([c, r]) => inArea(seance, c, r));
    expect(table.length).toBeGreaterThan(0);
    const cols = table.map(([c]) => c);
    const rows = table.map(([, r]) => r);
    const [left, right] = [Math.min(...cols), Math.max(...cols)];
    const [top, bottom] = [Math.min(...rows), Math.max(...rows)];
    // The table pieces form one solid rectangle.
    expect(table).toHaveLength((right - left + 1) * (bottom - top + 1));
    const chairAt = (c: number, r: number): boolean => isChair(tileAt('objects', c, r));
    const sides = {
      top: cols.some((c) => chairAt(c, top - 1)),
      bottom: cols.some((c) => chairAt(c, bottom + 1)),
      left: rows.some((r) => chairAt(left - 1, r)),
      right: rows.some((r) => chairAt(right + 1, r)),
    };
    expect(sides).toEqual({ top: true, bottom: true, left: true, right: true });
  });

  it('turns every chair beside a meeting or lunch table toward that table (Req 6.17)', () => {
    // Facings are named by the direction the seat faces; `office-chair` is the back view (facing up).
    const toward: ReadonlyArray<readonly [dc: number, dr: number, facing: string]> = [
      [0, -1, 'office-chair'], // table above the chair
      [0, 1, 'office-chair-front'], // table below the chair
      [1, 0, 'office-chair-right'], // table right of the chair
      [-1, 0, 'office-chair-left'], // table left of the chair
    ];
    let checked = 0;
    const wrong: string[] = [];
    for (const [c, r, n] of objectsNamed(isChair)) {
      const tables = toward.filter(([dc, dr]) => isMeetingTable(tileAt('objects', c + dc, r + dr)));
      if (tables.length === 0) continue;
      checked++;
      expect(tables, `chair (${c},${r}) touches one table side`).toHaveLength(1);
      const facing = tables[0]?.[2];
      if (n !== facing) wrong.push(`(${c},${r}) is ${n}, expected ${facing}`);
    }
    // Séance: 4 + 4 + 2 + 2; Break Room: 2 lunch tables × 4.
    expect(checked).toBe(20);
    expect(wrong).toEqual([]);
  });

  it('puts every lounge set fully on a rug: a sofa facing the coffee table, an armchair each side (Req 6.17)', () => {
    const tables = objectsNamed((n) => n === 'coffee-table-left');
    expect(tables.length).toBe(4); // two in the Lobby, two in the Lounge
    expect(objectsNamed((n) => n.startsWith('coffee-table-')).length).toBe(tables.length * 3);
    const isRug = (c: number, r: number): boolean => !!tileAt('floor', c, r)?.startsWith('rug-');
    for (const [c, r] of tables) {
      const where = `coffee table (${c},${r})`;
      // Every piece (sofa, table, both armchairs) stands on rug Tiles, and the
      // rug runs one row past the table in front.
      const pieces = [
        ...[c, c + 1, c + 2].flatMap((x) => [
          [x, r - 1],
          [x, r],
        ]),
        [c - 1, r],
        [c + 3, r],
      ];
      for (const [x, y] of pieces) {
        expect(isRug(x as number, y as number), `${where} piece (${x},${y}) on a rug`).toBe(true);
      }
      for (let x = c - 1; x <= c + 3; x++) {
        expect(isRug(x, r + 1), `${where} rug in front at (${x},${r + 1})`).toBe(true);
      }
      expect(
        [c, c + 1, c + 2].map((x) => tileAt('objects', x, r - 1)),
        `${where} sofa`,
      ).toEqual(['sofa-left', 'sofa-mid', 'sofa-right']);
      expect(tileAt('objects', c - 1, r), `${where} left armchair`).toBe('armchair');
      expect(tileAt('objects', c + 3, r), `${where} right armchair`).toBe('armchair');
    }
  });

  it('runs a kitchen counter with a fridge, coffee machine, water cooler, and vending machine in the Break Room', () => {
    const breakRoom = areaNamed('Break Room');
    const inBreak = (match: (n: string) => boolean): boolean =>
      objectsNamed(match).some(([c, r]) => inArea(breakRoom, c, r));
    expect({
      counter: inBreak((n) => n.startsWith('kitchen-counter-')),
      fridge: inBreak((n) => n === 'fridge'),
      coffee: inBreak((n) => n === 'coffee-machine'),
      cooler: inBreak((n) => n === 'water-cooler'),
      vending: inBreak((n) => n.startsWith('vending-machine-')),
    }).toEqual({ counter: true, fridge: true, coffee: true, cooler: true, vending: true });
    // The run stands against the back wall, in the room's top row.
    const counter = objectsNamed((n) => n.startsWith('kitchen-counter-'));
    for (const [, r] of counter) expect(r).toBe(breakRoom.row);
  });

  it('places no window Tile, one wall material, and wall décor on a wall face (Req 6.18, 29.14)', () => {
    expect(cells.filter(([, , , n]) => /window/.test(n))).toEqual([]);
    const materials = new Set(
      cells
        .filter(([l, , , n]) => l === 'walls' && /^wall-(.*)-(top|face|side)$/.test(n))
        .map(([, , , n]) => n.split('-')[1]),
    );
    expect([...materials]).toEqual(['light']);
    const decor = cells.filter(([l, , , n]) => l === 'walls' && DECOR_TILES.has(n));
    expect(decor.length).toBeGreaterThan(0);
    for (const [, c, r, n] of decor) {
      expect(tileAt('walls', c, r - 1), `${n} (${c},${r}) under a wall top`).toBe('wall-light-top');
      const below = tileAt('walls', c, r + 1);
      expect(!!tileAt('floor', c, r + 1) && !below?.startsWith('wall-'), `${n} (${c},${r})`).toBe(
        true,
      );
    }
  });

  it('draws 1-Tile vertical walls with the wall-side Tile, with no stubs above side doorways', () => {
    const bad: string[] = [];
    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        const name = tileAt('walls', col, row);
        if (!name || !/^wall-.*-(top|face)$/.test(name)) continue;
        const open = (c: number): boolean => c < 0 || c >= map.width || walkable(c, row);
        if (open(col - 1) && open(col + 1)) bad.push(`${name} (${col},${row})`);
      }
    }
    expect(bad).toEqual([]);
    expect(placedNames.has('wall-light-side')).toBe(true);
  });

  it('varies the Pumpkin Patch grass with more than one grass Tile', () => {
    const grass = cells.filter(
      ([l, c, r, n]) => l === 'floor' && n.startsWith('grass') && inArea(spawnArea, c, r),
    );
    const kinds = new Set(grass.map(([, , , n]) => n));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
    const plain = grass.filter(([, , , n]) => n === 'grass').length;
    expect(plain / grass.length).toBeLessThan(0.85);
  });
});
