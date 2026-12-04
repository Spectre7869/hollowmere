import { describe, expect, it } from 'vitest';
import {
  GHOSTLY_CYAN,
  GHOST_GLOW,
  HOLLOWMERE_PALETTE,
  SPIRIT_TEAL,
  VOID_BLACK,
} from '@hollowmere/shared';
import { captureGenerator } from '../capture';
import { pixelHex } from '../draw';
import { validatePaletteImage, type PixelImage } from '../png';
import {
  TILE_ASSETS,
  TILE_OBJECTS,
  TILE_SIZE,
  objectSize,
  sizedParts,
  tileObjectPartPath,
  tilesGenerator,
  type TileObject,
} from './tiles';

const colorsOf = (img: PixelImage): Set<string> => {
  const out = new Set<string>();
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const hex = pixelHex(img, x, y);
      if (hex !== null) out.add(hex);
    }
  }
  return out;
};

const isFullyOpaque = (img: PixelImage): boolean => {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 255) return false;
  return true;
};

describe('tiles generator', () => {
  it('writes exactly the listed Tiles, covering every Map layer group', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    expect([...images.keys()].sort()).toEqual([...TILE_ASSETS].sort());
    for (const group of ['floor', 'walls', 'objects', 'above', 'courtyard', 'effects']) {
      expect(TILE_ASSETS.some((p) => p.startsWith(`tiles/${group}/`))).toBe(true);
    }
    expect(TILE_ASSETS).toContain('tiles/objects/bookshelf.png');
    for (const name of ['armchair', 'fridge', 'coffee-machine']) {
      expect(TILE_ASSETS).toContain(`tiles/objects/${name}.png`);
    }
    // The whiteboard is a Multi_Tile_Object now; no single-tile whiteboard remains.
    expect(TILE_ASSETS).not.toContain('tiles/objects/whiteboard.png');
  });

  it('makes every Tile exactly 32x32 and palette-only', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    for (const [path, img] of images) {
      expect([path, img.width, img.height]).toEqual([path, TILE_SIZE, TILE_SIZE]);
      expect(validatePaletteImage(img).ok).toBe(true);
    }
  });

  it('keeps floor, wall, and ground Tiles fully opaque and objects partly transparent', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    for (const [path, img] of images) {
      if (
        /^tiles\/(floor|walls)\//.test(path) ||
        /courtyard\/(grass|dirt-path|open-grave)/.test(path)
      ) {
        expect([path, isFullyOpaque(img)]).toEqual([path, true]);
      }
      if (path.startsWith('tiles/objects/')) {
        expect([path, isFullyOpaque(img)]).toEqual([path, false]);
      }
    }
  });

  it('writes the calm office floor set, with no herringbone', () => {
    const floors = TILE_ASSETS.filter((p) => p.startsWith('tiles/floor/'))
      .map((p) => p.slice('tiles/floor/'.length, -'.png'.length))
      .filter((n) => !n.startsWith('rug-')); // rug parts are checked on their own below
    expect(floors.sort()).toEqual(
      [
        'brick-bond',
        'carpet-grey',
        'carpet-navy',
        'carpet-orange',
        'carpet-purple',
        'carpet-teal',
        'checker',
        'wood',
      ].sort(),
    );
  });

  it('draws each floor in 2–3 close shades of one family with no single-pixel speckle', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const familyOf = new Map(HOLLOWMERE_PALETTE.map((c) => [c.hex, c.family]));
    for (const [path, img] of images) {
      if (!path.startsWith('tiles/floor/')) continue;
      const colors = colorsOf(img);
      expect([path, colors.size >= 2 && colors.size <= 3]).toEqual([path, true]);
      expect([path, new Set([...colors].map((c) => familyOf.get(c))).size]).toEqual([path, 1]);
      // Every pixel shares its color with at least one wrapped 4-neighbor, so
      // there are no isolated specks, also across the Tile edge.
      const at = (x: number, y: number): string | null =>
        pixelHex(img, (x + TILE_SIZE) % TILE_SIZE, (y + TILE_SIZE) % TILE_SIZE);
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          const c = at(x, y);
          const lonely = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].every(
            (n) => n !== c,
          );
          expect([path, x, y, lonely]).toEqual([path, x, y, false]);
        }
      }
    }
  });

  it('gives the courtyard props a transparent background', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    for (const name of ['pumpkin', 'tombstone', 'iron-fence']) {
      const img = images.get(`tiles/courtyard/${name}.png`);
      expect(img).toBeDefined();
      if (img) expect([name, isFullyOpaque(img)]).toEqual([name, false]);
    }
  });

  it('gives each wall material a top, a face, and a side Tile, with no window Tile', () => {
    const walls = TILE_ASSETS.filter((p) => p.startsWith('tiles/walls/')).map((p) =>
      p.slice('tiles/walls/'.length, -'.png'.length),
    );
    const decor = walls.filter((n) => n.startsWith('wall-'));
    const materials = new Set(
      walls.filter((n) => n.endsWith('-top')).map((n) => n.slice(0, -'-top'.length)),
    );
    expect([...materials].sort()).toEqual(['accent', 'light']);
    for (const m of materials) {
      expect(walls).toContain(`${m}-top`);
      expect(walls).toContain(`${m}-face`);
      expect(walls).toContain(`${m}-side`);
    }
    // Every other wall Tile is a top, a face, or a side of a known material.
    for (const n of walls.filter((w) => !decor.includes(w))) {
      const m = n.replace(/-(top|face|side)$/, '');
      expect([n, materials.has(m) && m !== n]).toEqual([n, true]);
    }
    expect(walls.filter((n) => n.includes('window'))).toEqual([]);
  });

  it('writes 32x32 Wall_Decor_Tiles drawn on the light wall face (Req 29.14)', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const face = images.get('tiles/walls/light-face.png');
    const names = ['wall-picture', 'wall-poster', 'wall-clock', 'wall-banner'];
    for (const name of names) {
      const img = images.get(`tiles/walls/${name}.png`);
      expect([name, img?.width, img?.height]).toEqual([name, TILE_SIZE, TILE_SIZE]);
      if (!img || !face) continue;
      // The face shows through around the item, the baseboard is untouched,
      // and the item has a void-black outline.
      expect([name, pixelHex(img, 0, 0)]).toEqual([name, pixelHex(face, 0, 0)]);
      for (let x = 0; x < TILE_SIZE; x++) {
        expect([name, x, pixelHex(img, x, TILE_SIZE - 1)]).toEqual([
          name,
          x,
          pixelHex(face, x, TILE_SIZE - 1),
        ]);
      }
      expect([name, colorsOf(img).has(VOID_BLACK)]).toEqual([name, true]);
    }
  });

  it('draws the wall-side Tile with identical rows, so a vertical wall shows no banding', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    for (const m of ['light', 'accent']) {
      const img = images.get(`tiles/walls/${m}-side.png`);
      expect(img).toBeDefined();
      if (!img) continue;
      for (let y = 1; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          expect([m, x, y, pixelHex(img, x, y)]).toEqual([m, x, y, pixelHex(img, x, 0)]);
        }
      }
    }
  });

  it('draws every wall Tile with no isolated pixels (no dither or speckle)', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const face = images.get('tiles/walls/light-face.png');
    expect(face).toBeDefined();
    let checked = 0;
    for (const [path, img] of images) {
      if (!path.startsWith('tiles/walls/')) continue;
      checked++;
      const name = path.slice('tiles/walls/'.length, -'.png'.length);
      // Wall runs repeat horizontally and wall-side columns stack vertically,
      // so x always wraps and y wraps for side Tiles only.
      const wrapY = name.endsWith('-side');
      const at = (x: number, y: number): string | null => {
        if (!wrapY && (y < 0 || y >= TILE_SIZE)) return null;
        return pixelHex(img, (x + TILE_SIZE) % TILE_SIZE, (y + TILE_SIZE) % TILE_SIZE);
      };
      // Wall_Decor_Tiles: only the wall background around the item is
      // checked; the item's own features (eyes, clock hands) are art.
      const isDecor = name.startsWith('wall-');
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          const c = at(x, y);
          if (isDecor && face && c !== pixelHex(face, x, y)) continue;
          const lonely = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].every(
            (n) => n !== c,
          );
          expect([path, x, y, lonely]).toEqual([path, x, y, false]);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('draws the courtyard ground and the dust motes with no isolated pixels (no speckle)', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const names = [
      'courtyard/grass',
      'courtyard/grass-tufts',
      'courtyard/grass-leaves',
      'courtyard/dirt-path',
      'effects/dust',
    ];
    for (const name of names) {
      const img = images.get(`tiles/${name}.png`);
      expect(img, name).toBeDefined();
      if (!img) continue;
      // Ground Tiles repeat in both directions, so both axes wrap.
      const at = (x: number, y: number): string | null =>
        pixelHex(img, (x + TILE_SIZE) % TILE_SIZE, (y + TILE_SIZE) % TILE_SIZE);
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          const c = at(x, y);
          if (c === null) continue; // transparent dust background
          const lonely = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].every(
            (n) => n !== c,
          );
          expect([name, x, y, lonely]).toEqual([name, x, y, false]);
        }
      }
    }
  });

  it('keeps the grass variants seamless with the grass base along every Tile edge', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const base = images.get('tiles/courtyard/grass.png');
    expect(base).toBeDefined();
    for (const name of ['grass-tufts', 'grass-leaves']) {
      const img = images.get(`tiles/courtyard/${name}.png`);
      expect(img, name).toBeDefined();
      if (!img || !base) continue;
      // The outer 2-px border matches the base, so a variant next to plain
      // grass (or another variant) joins exactly like grass next to grass.
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          if (x >= 2 && x < TILE_SIZE - 2 && y >= 2 && y < TILE_SIZE - 2) continue;
          expect([name, x, y, pixelHex(img, x, y)]).toEqual([name, x, y, pixelHex(base, x, y)]);
        }
      }
    }
  });

  it('draws soft dust: a few low-alpha motes', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const img = images.get('tiles/effects/dust.png');
    expect(img).toBeDefined();
    let visible = 0;
    for (let i = 3; i < (img?.data.length ?? 0); i += 4) {
      const a = img?.data[i] ?? 0;
      if (a === 0) continue;
      visible++;
      expect(a).toBeLessThanOrEqual(64);
    }
    expect(visible).toBeGreaterThan(0);
    expect(visible).toBeLessThanOrEqual(32);
  });

  it('writes every Multi_Tile_Object part as a 32x32 `{object}-{part}` Tile at a unique offset', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    expect(TILE_OBJECTS.map((o) => o.object).sort()).toEqual(
      [
        'autumn-tree',
        'coffee-table',
        'desk',
        'desk-dual',
        'desk-laptop',
        'kitchen-counter',
        'meeting-table',
        'meeting-table-long',
        'monstera',
        'ping-pong-table',
        'reception-counter',
        'rug',
        'sofa',
        'vending-machine',
        'whiteboard',
      ].sort(),
    );
    const dirs = { floor: 'floor', objects: 'objects', aboveAvatar: 'above' } as const;
    for (const obj of TILE_OBJECTS) {
      expect(obj.parts.length).toBeGreaterThan(1);
      const offsets = new Set(obj.parts.map((p) => `${p.dx},${p.dy}`));
      expect([obj.object, offsets.size]).toEqual([obj.object, obj.parts.length]);
      for (const p of obj.parts) {
        expect(p.tile).toMatch(new RegExp(`^${obj.object}-[a-z]+(-[a-z]+)*$`));
        expect(p.dx).toBeGreaterThanOrEqual(0);
        expect(p.dy).toBeGreaterThanOrEqual(0);
        const path = tileObjectPartPath(p);
        expect(path).toBe(`tiles/${dirs[p.layer]}/${p.tile}.png`);
        const img = images.get(path);
        expect([path, img?.width, img?.height]).toEqual([path, TILE_SIZE, TILE_SIZE]);
      }
    }
  });

  it('lays the rug out as a stretchable 3x3 floor-layer template of opaque Tiles with no shadow', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const rug = TILE_OBJECTS.find((o) => o.object === 'rug');
    expect(rug?.repeat).toBe('xy');
    expect(rug?.parts.map((p) => [p.tile, p.dx, p.dy, p.layer])).toEqual([
      ['rug-tl', 0, 0, 'floor'],
      ['rug-tm', 1, 0, 'floor'],
      ['rug-tr', 2, 0, 'floor'],
      ['rug-ml', 0, 1, 'floor'],
      ['rug-mm', 1, 1, 'floor'],
      ['rug-mr', 2, 1, 'floor'],
      ['rug-bl', 0, 2, 'floor'],
      ['rug-bm', 1, 2, 'floor'],
      ['rug-br', 2, 2, 'floor'],
    ]);
    for (const p of rug?.parts ?? []) {
      const img = images.get(tileObjectPartPath(p));
      // Fully opaque, so it is drawn edge to edge with no margin and no Drop_Shadow.
      expect([p.tile, img !== undefined && isFullyOpaque(img)]).toEqual([p.tile, true]);
      if (img) expect([p.tile, colorsOf(img).has(VOID_BLACK)]).toEqual([p.tile, false]);
    }
  });

  it('makes the reception counter a 3x1 objects-layer template that stretches in x', () => {
    const counter = TILE_OBJECTS.find((o) => o.object === 'reception-counter');
    expect(counter?.repeat).toBe('x');
    expect(counter?.parts.map((p) => [p.tile, p.dx, p.dy, p.layer])).toEqual([
      ['reception-counter-left', 0, 0, 'objects'],
      ['reception-counter-mid', 1, 0, 'objects'],
      ['reception-counter-right', 2, 0, 'objects'],
    ]);
    // Only the rug and the reception counter stretch.
    expect(TILE_OBJECTS.filter((o) => o.repeat).map((o) => o.object)).toEqual([
      'rug',
      'reception-counter',
    ]);
  });

  it('sizes a stretchable object by repeating its middle column and row', () => {
    const find = (name: string): TileObject => {
      const obj = TILE_OBJECTS.find((o) => o.object === name);
      if (!obj) throw new Error(name);
      return obj;
    };
    const grid = (obj: TileObject, w: number, h: number): string[][] => {
      const rows = Array.from({ length: h }, () => new Array<string>(w).fill(''));
      for (const p of sizedParts(obj, w, h)) {
        const row = rows[p.dy];
        if (row) row[p.dx] = p.tile.slice(obj.object.length + 1);
      }
      return rows;
    };
    const rug = find('rug');
    expect(grid(rug, 2, 2)).toEqual([
      ['tl', 'tr'],
      ['bl', 'br'],
    ]);
    expect(grid(rug, 4, 3)).toEqual([
      ['tl', 'tm', 'tm', 'tr'],
      ['ml', 'mm', 'mm', 'mr'],
      ['bl', 'bm', 'bm', 'br'],
    ]);
    expect(sizedParts(rug, 5, 3).every((p) => p.layer === 'floor')).toBe(true);
    const counter = find('reception-counter');
    expect(grid(counter, 2, 1)).toEqual([['left', 'right']]);
    expect(grid(counter, 6, 1)).toEqual([['left', 'mid', 'mid', 'mid', 'mid', 'right']]);
    // Too small, a counter taller than its template, and resizing a fixed object all throw.
    expect(() => sizedParts(rug, 1, 3)).toThrow();
    expect(() => sizedParts(counter, 4, 2)).toThrow();
    expect(() => sizedParts(find('sofa'), 4, 1)).toThrow();
    expect(sizedParts(find('sofa'), 3, 1)).toEqual(find('sofa').parts);
  });

  it('joins repeated middle parts without a seam at any size', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const K = 3; // edge pixels compared, covering outlines and 2-px Drop_Shadows
    const img = (obj: TileObject, dx: number, dy: number): PixelImage => {
      const p = obj.parts.find((q) => q.dx === dx && q.dy === dy);
      const out = p && images.get(tileObjectPartPath(p));
      if (!out) throw new Error(`${obj.object} has no part at (${dx},${dy})`);
      return out;
    };
    // Same pixels in columns [x0, x0 + K) of a and b (or rows, for `rows`).
    const sameBand = (a: PixelImage, b: PixelImage, from: number, rows: boolean): boolean => {
      for (let i = from; i < from + K; i++) {
        for (let j = 0; j < TILE_SIZE; j++) {
          const [x, y] = rows ? [j, i] : [i, j];
          const ia = (y * TILE_SIZE + x) * 4;
          for (let c = 0; c < 4; c++) if (a.data[ia + c] !== b.data[ia + c]) return false;
        }
      }
      return true;
    };
    const stretchable = TILE_OBJECTS.filter((o) => o.repeat);
    expect(stretchable.length).toBeGreaterThan(0);
    for (const obj of stretchable) {
      const { h } = objectSize(obj);
      // Whatever follows the left part or a middle part starts like the middle
      // part, and whatever precedes the right part ends like the middle part,
      // so every joint (left|mid, mid|mid, mid|right, left|right) is one the
      // whole drawing already has.
      for (let dy = 0; dy < h; dy++) {
        const where = `${obj.object} row ${dy}`;
        expect([where, sameBand(img(obj, 0, dy), img(obj, 1, dy), TILE_SIZE - K, false)]).toEqual([
          where,
          true,
        ]);
        expect([where, sameBand(img(obj, 1, dy), img(obj, 2, dy), 0, false)]).toEqual([
          where,
          true,
        ]);
      }
      if (obj.repeat !== 'xy') continue;
      for (let dx = 0; dx < 3; dx++) {
        const where = `${obj.object} column ${dx}`;
        expect([where, sameBand(img(obj, dx, 0), img(obj, dx, 1), TILE_SIZE - K, true)]).toEqual([
          where,
          true,
        ]);
        expect([where, sameBand(img(obj, dx, 1), img(obj, dx, 2), 0, true)]).toEqual([where, true]);
      }
    }
  });

  it('lays out the whiteboard and the new furniture in their part arrangements', () => {
    const layout = (object: string): Array<[string, number, number]> =>
      (TILE_OBJECTS.find((o) => o.object === object)?.parts ?? []).map((p) => [p.tile, p.dx, p.dy]);
    expect(layout('whiteboard')).toEqual([
      ['whiteboard-left', 0, 0],
      ['whiteboard-right', 1, 0],
    ]);
    expect(layout('coffee-table')).toEqual([
      ['coffee-table-left', 0, 0],
      ['coffee-table-mid', 1, 0],
      ['coffee-table-right', 2, 0],
    ]);
    expect(layout('kitchen-counter')).toEqual([
      ['kitchen-counter-left', 0, 0],
      ['kitchen-counter-mid', 1, 0],
      ['kitchen-counter-right', 2, 0],
    ]);
    expect(layout('meeting-table')).toEqual([
      ['meeting-table-tl', 0, 0],
      ['meeting-table-tm', 1, 0],
      ['meeting-table-tr', 2, 0],
      ['meeting-table-bl', 0, 1],
      ['meeting-table-bm', 1, 1],
      ['meeting-table-br', 2, 1],
    ]);
    const longCols = ['l', 'ml', 'cl', 'cr', 'mr', 'r'];
    expect(layout('meeting-table-long')).toEqual(
      ['t', 'b'].flatMap((r, dy) =>
        longCols.map((c, dx) => [`meeting-table-long-${r}${c}`, dx, dy]),
      ),
    );
    for (const o of TILE_OBJECTS.filter((t) => t.object !== 'rug')) {
      expect([o.object, o.parts.some((p) => p.layer === 'floor')]).toEqual([o.object, false]);
    }
  });

  it('draws three visually distinct 2x1 desk workstation variants', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const variants = ['desk', 'desk-dual', 'desk-laptop'];
    const pixels = variants.map((v) => {
      const obj = TILE_OBJECTS.find((o) => o.object === v);
      expect(obj?.parts.map((p) => [p.tile, p.dx, p.dy, p.layer])).toEqual([
        [`${v}-left`, 0, 0, 'objects'],
        [`${v}-right`, 1, 0, 'objects'],
      ]);
      return (obj?.parts ?? [])
        .map((p) => Buffer.from(images.get(tileObjectPartPath(p))?.data ?? []).toString('hex'))
        .join('|');
    });
    expect(new Set(pixels).size).toBe(variants.length);
    // Every variant shares the same light desk top, so they line up in a row.
    const topColor = (v: string): string | null => {
      const img = images.get(`tiles/objects/${v}-left.png`);
      return img ? pixelHex(img, 8, 20) : null;
    };
    expect(new Set(variants.map(topColor)).size).toBe(1);
  });

  it('draws four distinct office chair facings in the metal ramp with a void-black outline', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const familyOf = new Map(HOLLOWMERE_PALETTE.map((c) => [c.hex, c.family]));
    const facings = [
      'office-chair',
      'office-chair-front',
      'office-chair-left',
      'office-chair-right',
    ];
    const pixels = facings.map((f) => {
      const img = images.get(`tiles/objects/${f}.png`);
      expect(img, f).toBeDefined();
      if (!img) return '';
      const colors = colorsOf(img);
      expect([f, colors.has(VOID_BLACK)]).toEqual([f, true]);
      const families = new Set(
        [...colors].filter((c) => c !== VOID_BLACK).map((c) => familyOf.get(c)),
      );
      expect([f, [...families]]).toEqual([f, ['metal']]);
      return Buffer.from(img.data).toString('hex');
    });
    expect(new Set(pixels).size).toBe(facings.length);
    // The backrest rises above the seat on the side opposite the facing, so the
    // top rows (above the seat and armrest) are opaque only on the back half.
    const topHalves = (f: string): [left: number, right: number] => {
      const img = images.get(`tiles/objects/${f}.png`);
      const out: [number, number] = [0, 0];
      for (let y = 0; y < 9; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          if (img && (img.data[(y * TILE_SIZE + x) * 4 + 3] ?? 0) === 255) {
            out[x < TILE_SIZE / 2 ? 0 : 1]++;
          }
        }
      }
      return out;
    };
    const [rl, rr] = topHalves('office-chair-right');
    const [ll, lr] = topHalves('office-chair-left');
    expect(rl).toBeGreaterThan(0);
    expect(rr).toBe(0);
    expect(lr).toBeGreaterThan(0);
    expect(ll).toBe(0);
  });

  it('keeps the bean bag out of the pumpkin family so it never reads as a pumpkin', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const familyOf = new Map(HOLLOWMERE_PALETTE.map((c) => [c.hex, c.family]));
    const img = images.get('tiles/objects/bean-bag.png');
    expect(img).toBeDefined();
    if (img) {
      const families = new Set([...colorsOf(img)].map((c) => familyOf.get(c)));
      expect(families.has('pumpkin')).toBe(false);
    }
  });

  it('casts a void-black Drop_Shadow on the bottom-row or right-column Tiles of each shadowed object', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const hasShadow = (img: PixelImage | undefined): boolean => {
      if (!img) return false;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const a = img.data[(y * img.width + x) * 4 + 3] ?? 0;
          if (a >= 64 && a <= 96 && pixelHex(img, x, y) === VOID_BLACK) return true;
        }
      }
      return false;
    };
    const single: Record<string, string> = {
      'office-chair': 'tiles/objects/office-chair.png',
      'office-chair-front': 'tiles/objects/office-chair-front.png',
      'office-chair-left': 'tiles/objects/office-chair-left.png',
      'office-chair-right': 'tiles/objects/office-chair-right.png',
      'bean-bag': 'tiles/objects/bean-bag.png',
      'potted-plant': 'tiles/objects/potted-plant.png',
      'water-cooler': 'tiles/objects/water-cooler.png',
      bookshelf: 'tiles/objects/bookshelf.png',
      armchair: 'tiles/objects/armchair.png',
      fridge: 'tiles/objects/fridge.png',
      'coffee-machine': 'tiles/objects/coffee-machine.png',
      'server-rack': 'tiles/objects/server-rack.png',
      'jack-o-lantern': 'tiles/objects/jack-o-lantern.png',
      candle: 'tiles/objects/candle.png',
      'cauldron-coffee-pot': 'tiles/objects/cauldron-coffee-pot.png',
      'ghost-plush': 'tiles/objects/ghost-plush.png',
      tombstone: 'tiles/courtyard/tombstone.png',
    };
    for (const [name, path] of Object.entries(single)) {
      expect([name, hasShadow(images.get(path))]).toEqual([name, true]);
    }
    // Floor-layer objects (the rug) are part of the floor and cast no shadow.
    for (const obj of TILE_OBJECTS.filter((o) => o.parts.every((p) => p.layer !== 'floor'))) {
      const maxDx = Math.max(...obj.parts.map((p) => p.dx));
      const maxDy = Math.max(...obj.parts.map((p) => p.dy));
      const edge = obj.parts.filter((p) => p.dx === maxDx || p.dy === maxDy);
      const shadowed = edge.some((p) => hasShadow(images.get(tileObjectPartPath(p))));
      expect([obj.object, shadowed]).toEqual([obj.object, true]);
    }
  });

  it('uses semi-transparent pixels in the fog texture', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    const fog = images.get('tiles/effects/fog.png');
    expect(fog).toBeDefined();
    const alphas = new Set<number>();
    for (let i = 3; i < (fog?.data.length ?? 0); i += 4) alphas.add(fog?.data[i] ?? 0);
    expect([...alphas].some((a) => a > 0 && a < 255)).toBe(true);
  });

  it('reserves ghostly cyan for runtime interaction overlays, not Tile art', async () => {
    const { images } = await captureGenerator(tilesGenerator);
    for (const [path, img] of images) {
      const colors = colorsOf(img);
      for (const cyan of [GHOSTLY_CYAN, GHOST_GLOW, SPIRIT_TEAL]) {
        expect([path, colors.has(cyan)]).toEqual([path, false]);
      }
    }
  });

  it('is deterministic for its seed', async () => {
    const a = await captureGenerator(tilesGenerator);
    const b = await captureGenerator(tilesGenerator);
    for (const [path, img] of a.images) {
      expect(Buffer.from(img.data).equals(Buffer.from(b.images.get(path)?.data ?? []))).toBe(true);
    }
  });
});
