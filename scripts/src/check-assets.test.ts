import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { BONE, GHOSTLY_CYAN, VOID_BLACK, hexToRgb } from '@hollowmere/shared';
import {
  BODY_TYPES,
  DIRECTIONS,
  MIN_PARTS_PER_KIND,
  PART_KINDS,
  REQUIRED_EFFECTS,
  REQUIRED_ICONS,
  REQUIRED_PHASE1_IMAGES,
  REQUIRED_PHASE1_SOUNDS,
  REQUIRED_SOUNDS,
  WALK_FRAMES,
  bodyFramePath,
  partFramePath,
} from './asset-inventory';
import { KNOCK_EFFECT_PATH } from './generators/effects';
import { encodeWav } from './wav';
import {
  checkAssetFiles,
  checkInventory,
  findPaletteViolations,
  type AssetListing,
} from './check-assets';
import { PNG_SIGNATURE, PixelImage, encodePng } from './png';
import { decodePng } from './png-decode';

// ---------------------------------------------------------------- fixtures

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: Buffer): number => {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, payload: Buffer): Buffer => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), payload]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(payload.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** Encodes raw RGBA without palette validation, so tests can write off-palette pixels. */
function rawRgbaPng(width: number, height: number, rgba: number[][]): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  rgba.forEach((px, i) => {
    const y = Math.floor(i / width);
    const x = i % width;
    Buffer.from(px).copy(raw, y * (width * 4 + 1) + 1 + x * 4);
  });
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function palettePng(size: number): Buffer {
  const img = new PixelImage(size, size);
  img.fillRect(0, 0, size, size, VOID_BLACK);
  img.setPixel(1, 1, BONE);
  img.setPixel(2, 2, GHOSTLY_CYAN, 100);
  const png = encodePng(img);
  if (!png.ok) throw new Error(png.error.message);
  return png.value;
}

/** Every path required by Req 29.6–29.9, with 2 idle frames per direction. */
function completeInventoryPaths(): string[] {
  const paths: string[] = [];
  const frames = [
    ...[0, 1].map((i) => ['idle', i] as const),
    ...Array.from({ length: WALK_FRAMES }, (_, i) => ['walk', i] as const),
  ];
  for (const body of BODY_TYPES) {
    for (const dir of DIRECTIONS) {
      for (const [anim, i] of frames) {
        paths.push(bodyFramePath(body, dir, anim, i));
        for (const kind of PART_KINDS) {
          for (let p = 0; p < MIN_PARTS_PER_KIND; p++) {
            paths.push(partFramePath(kind, `part-${p}`, body, dir, anim, i));
          }
        }
      }
    }
  }
  return [
    ...paths,
    ...REQUIRED_EFFECTS,
    ...REQUIRED_ICONS,
    ...REQUIRED_PHASE1_IMAGES.keys(),
    'tiles/floor/wood.png',
  ];
}

/** Every PNG at 32×32, except the Phase-1 assets, which get their required size. */
const sizeOf = (path: string, size = 32): { width: number; height: number } =>
  REQUIRED_PHASE1_IMAGES.get(path) ?? { width: size, height: size };

const listingOf = (paths: string[], size = 32): Map<string, { width: number; height: number }> =>
  new Map(paths.map((p) => [p, sizeOf(p, size)]));

function wavBytes(peak: number): Uint8Array {
  const samples = Array.from({ length: 100 }, (_, i) => (i === 50 ? peak : 0));
  const wav = encodeWav(samples, { sampleRate: 22050 });
  if (!wav.ok) throw new Error(wav.error.message);
  return wav.value;
}

const allWavs = (peak = 0.39): Map<string, Uint8Array> =>
  new Map(
    [...REQUIRED_SOUNDS, ...REQUIRED_PHASE1_SOUNDS].map((p) => [
      p,
      wavBytes(REQUIRED_PHASE1_SOUNDS.includes(p) ? peak : 0.8),
    ]),
  );

// ---------------------------------------------------------------- tests

describe('decodePng', () => {
  it('round-trips the writer output', () => {
    const decoded = decodePng(palettePng(4));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect([decoded.value.width, decoded.value.height]).toEqual([4, 4]);
    expect(decoded.value.getPixel(2, 2)).toEqual([...hexToRgb(GHOSTLY_CYAN), 100]);
  });

  it('returns an error for non-PNG bytes', () => {
    expect(decodePng(Buffer.from('not a png')).ok).toBe(false);
  });
});

describe('findPaletteViolations / checkAssetFiles palette rule', () => {
  it('reports the file name and color of an off-palette pixel', () => {
    const png = rawRgbaPng(2, 1, [
      [0x0b, 0x0a, 0x14, 255],
      [0x12, 0x34, 0x56, 255],
    ]);
    const issues = checkAssetFiles(new Map([['tiles/floor/bad.png', png]])).filter(
      (i) => i.kind === 'palette',
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ file: 'tiles/floor/bad.png', color: '#123456' });
    expect(issues[0]?.message).toContain('#123456');
  });

  it('exempts fully transparent pixels whatever their RGB', () => {
    const img = new PixelImage(2, 1, new Uint8Array([0x12, 0x34, 0x56, 0, 0xff, 0x00, 0xff, 0]));
    expect(findPaletteViolations('a.png', img)).toEqual([]);
  });

  it('reports a semi-transparent off-palette pixel', () => {
    const img = new PixelImage(1, 1, new Uint8Array([0xff, 0x00, 0xff, 128]));
    const issues = findPaletteViolations('fx.png', img);
    expect(issues).toEqual([
      expect.objectContaining({ kind: 'palette', file: 'fx.png', color: '#ff00ff' }),
    ]);
  });

  it('reports each distinct color once with its pixel count', () => {
    const img = new PixelImage(3, 1, new Uint8Array([1, 2, 3, 255, 1, 2, 3, 255, 4, 5, 6, 255]));
    const issues = findPaletteViolations('x.png', img);
    expect(issues.map((i) => i.color)).toEqual(['#010203', '#040506']);
    expect(issues[0]?.message).toContain('2 pixels');
  });
});

describe('checkInventory', () => {
  it('passes a complete, correctly sized inventory', () => {
    expect(checkInventory(listingOf(completeInventoryPaths()))).toEqual([]);
  });

  it('reports a missing required icon, effect, and body frame', () => {
    const removed = [
      'icons/mic-on.png',
      'effects/auras/cold-mist.png',
      bodyFramePath('plagueDoctor', 'left', 'walk', 3),
    ];
    const listing = listingOf(completeInventoryPaths().filter((p) => !removed.includes(p)));
    const issues = checkInventory(listing);
    expect(issues.filter((i) => i.kind === 'missing').map((i) => i.file)).toEqual(
      expect.arrayContaining(removed),
    );
  });

  it('reports a whole missing Body_Type and too few parts on an empty listing', () => {
    const issues = checkInventory(new Map());
    expect(issues).toContainEqual(
      expect.objectContaining({ kind: 'missing', file: 'characters/bodies/headless-gentleman/' }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({ kind: 'count', file: 'characters/outfits/' }),
    );
  });

  it('reports a Tile or character frame that is not 32x32', () => {
    const listing = listingOf(completeInventoryPaths());
    listing.set('tiles/floor/wood.png', { width: 32, height: 16 });
    listing.set(bodyFramePath('witch', 'up', 'idle', 0), { width: 64, height: 32 });
    const sizes = checkInventory(listing).filter((i) => i.kind === 'size');
    expect(sizes.map((i) => i.file).sort()).toEqual(
      ['characters/bodies/witch/up-idle-0.png', 'tiles/floor/wood.png'].sort(),
    );
  });

  it('does not apply the 32x32 rule to icons or UI chrome', () => {
    const listing: AssetListing = new Map([
      ...listingOf(completeInventoryPaths()),
      ['ui/parchment.png', { width: 64, height: 64 }],
      ['icons/chat.png', { width: 16, height: 16 }],
    ]);
    expect(checkInventory(listing)).toEqual([]);
  });

  it('requires part frames to match the Body_Type idle frame count', () => {
    const paths = completeInventoryPaths();
    paths.push(bodyFramePath('zombie', 'down', 'idle', 2));
    const issues = checkInventory(listingOf(paths));
    expect(issues).toHaveLength(PART_KINDS.length * MIN_PARTS_PER_KIND);
    expect(issues[0]?.file).toMatch(/zombie\/down-idle-2\.png$/);
  });
});

/** A clean asset set: every required PNG, each with its required size and palette colors. */
function cleanFiles(): Map<string, Uint8Array> {
  const bySize = new Map<string, Buffer>();
  return new Map(
    completeInventoryPaths().map((p) => {
      const { width, height } = sizeOf(p);
      const key = `${width}x${height}`;
      let png = bySize.get(key);
      if (!png) {
        const img = new PixelImage(width, height);
        img.fillRect(0, 0, width, height, VOID_BLACK);
        const enc = encodePng(img);
        if (!enc.ok) throw new Error(enc.error.message);
        png = enc.value;
        bySize.set(key, png);
      }
      return [p, png];
    }),
  );
}

describe('Phase-1 inventory (Req 55)', () => {
  it('lists the 15 glyphs, Name_Plate, and knock strip, matching the generators', () => {
    expect(REQUIRED_PHASE1_IMAGES.size).toBe(17);
    expect(REQUIRED_PHASE1_IMAGES.get(KNOCK_EFFECT_PATH)).toEqual({ width: 96, height: 32 });
    expect(REQUIRED_PHASE1_SOUNDS).toEqual(['sounds/knock.wav', 'sounds/ring.wav']);
  });
});

describe('checkAssetFiles', () => {
  it('passes a clean, complete asset set', () => {
    const files = cleanFiles();
    expect(checkAssetFiles(files)).toEqual([]);
    expect(checkAssetFiles(files, allWavs())).toEqual([]);
  });

  it('reports a missing Phase-1 icon, Name_Plate, and knock strip (Req 55)', () => {
    const removed = [
      'icons/reactions/heart.png',
      'icons/desk.png',
      'ui/name-plate.png',
      'effects/knock.png',
    ];
    const files = cleanFiles();
    for (const p of removed) files.delete(p);
    const issues = checkAssetFiles(files).filter((i) => i.kind === 'missing');
    expect(issues.map((i) => i.file).sort()).toEqual([...removed].sort());
  });

  it('reports a wrongly sized Phase-1 icon, Name_Plate, and knock strip (Req 55)', () => {
    const files = cleanFiles();
    files.set('icons/wave.png', palettePng(32));
    files.set('ui/name-plate.png', palettePng(12));
    files.set('effects/knock.png', palettePng(32));
    const issues = checkAssetFiles(files).filter((i) => i.kind === 'size');
    expect(issues.map((i) => [i.file, i.message])).toEqual([
      ['effects/knock.png', 'is 32x32, expected 96x32'],
      ['icons/wave.png', 'is 32x32, expected 16x16'],
      ['ui/name-plate.png', 'is 12x12, expected 24x12'],
    ]);
  });

  it('reports missing Phase-1 sounds, and a knock that peaks above 0.4', () => {
    const noRing = allWavs();
    noRing.delete('sounds/ring.wav');
    expect(checkAssetFiles(cleanFiles(), noRing)).toEqual([
      expect.objectContaining({ kind: 'missing', file: 'sounds/ring.wav' }),
    ]);
    const loud = allWavs();
    loud.set('sounds/knock.wav', wavBytes(0.6));
    expect(checkAssetFiles(cleanFiles(), loud)).toEqual([
      expect.objectContaining({ kind: 'size', file: 'sounds/knock.wav' }),
    ]);
  });

  it('still fails on a palette violation in a Phase-1 asset', () => {
    const files = cleanFiles();
    files.set('icons/wave.png', rawRgbaPng(16, 16, Array(256).fill([1, 2, 3, 255])));
    expect(checkAssetFiles(files)).toEqual([
      expect.objectContaining({ kind: 'palette', file: 'icons/wave.png', color: '#010203' }),
    ]);
  });

  it('reports an undecodable PNG without also calling it missing', () => {
    const files = cleanFiles();
    files.set('icons/lock.png', Buffer.from('garbage'));
    expect(checkAssetFiles(files)).toEqual([
      expect.objectContaining({ kind: 'unreadable', file: 'icons/lock.png' }),
    ]);
  });
});
