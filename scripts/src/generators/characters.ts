/**
 * Character generator (Req 3.2, 29.4, 29.6, 29.7): the 8 Body_Types and the
 * layered outfits, headwear, and accessories, plus the part catalog.
 *
 * Frames are 32×32 PNGs named by `asset-inventory.ts`:
 * `characters/bodies/{body}/{direction}-{idle|walk}-{n}.png` and
 * `characters/{outfits|headwear|accessories}/{partId}/{body}/{direction}-{animation}-{n}.png`.
 * Every Body_Type has 2 idle and 4 walk frames per direction, and every part
 * has the same frames for every Body_Type on the same frame origin.
 *
 * `characters/part-catalog.json` lists every Body_Type, part, tint, Aura, and
 * spawn/despawn effect with its path and playback data. Layers draw in
 * `layerOrder`: aura (`under`), body, outfit, accessory, headwear, aura (`over`).
 *
 * The art is procedural and uses no random numbers, so it never shifts the
 * seeded streams of other generator scripts.
 */
import {
  BODY_TYPES,
  DIRECTIONS,
  bodyDir,
  bodyFramePath,
  partFramePath,
  toPathSegment,
  type BodyTypeId,
} from '../asset-inventory';
import type { AssetGenerator } from '../generator';
import type { PixelImage } from '../png';
import { BODIES, shadowFor, type BodySpec } from './character-bodies';
import { NEUTRAL_RAMP, PARTS, TINTS, type PartSpec } from './character-parts';
import {
  IDLE_FPS,
  IDLE_FRAME_COUNT,
  SIZE,
  WALK_FPS,
  WALK_FRAME_COUNT,
  frameKeys,
  makeRig,
  mirrorPieces,
  renderPieces,
  silhouette,
  type FrameKey,
  type Piece,
  type Rig,
} from './character-rig';
import { AURA_SHEETS, SPAWN_SHEETS } from './effects';

export const PART_CATALOG_PATH = 'characters/part-catalog.json';

export const LAYER_ORDER = [
  'aura-under',
  'body',
  'outfit',
  'accessory',
  'headwear',
  'aura-over',
] as const;

const bodySpec = (id: BodyTypeId): BodySpec => {
  const spec = BODIES.find((b) => b.id === id);
  if (!spec) throw new Error(`no art for Body_Type "${id}"`);
  return spec;
};

interface BodyFrame {
  rig: Rig;
  pieces: Piece[];
  image: PixelImage;
}

/** Pieces in final screen orientation (left frames mirrored). */
const orient = (key: FrameKey, pieces: Piece[]): Piece[] =>
  key.direction === 'left' ? mirrorPieces(pieces) : pieces;

export function renderBodyFrame(id: BodyTypeId, key: FrameKey): BodyFrame {
  const body = bodySpec(id);
  const rig = makeRig(key);
  const pieces = orient(key, body.build(rig));
  return { rig, pieces, image: renderPieces(pieces, { shadow: shadowFor(body) }) };
}

export function renderPartFrame(
  part: PartSpec,
  id: BodyTypeId,
  key: FrameKey,
  bodyPieces?: Piece[],
): PixelImage {
  const body = bodySpec(id);
  const rig = makeRig(key);
  const under = bodyPieces ?? orient(key, body.build(rig));
  const pieces = orient(key, part.build(rig, body));
  return renderPieces(pieces, { outlineSkip: silhouette(under) });
}

export function buildPartCatalog(): unknown {
  const parts = (kind: PartSpec['kind']) =>
    PARTS.filter((p) => p.kind === kind).map((p) => ({
      id: p.id,
      name: p.name,
      path: `characters/${kind}/${p.id}`,
      tintable: p.tintable,
    }));
  return {
    version: 1,
    frameSize: SIZE,
    directions: [...DIRECTIONS],
    animations: {
      idle: { frames: IDLE_FRAME_COUNT, fps: IDLE_FPS, loop: true },
      walk: { frames: WALK_FRAME_COUNT, fps: WALK_FPS, loop: true },
    },
    framePath: '{path}/{direction}-{animation}-{frame}.png',
    bodyPartPath: '{path}/{body}',
    layerOrder: [...LAYER_ORDER],
    bodies: BODIES.map((b) => ({
      id: b.id,
      name: b.name,
      path: bodyDir(b.id),
      pathSegment: toPathSegment(b.id),
      floating: b.floating,
    })),
    outfits: parts('outfits'),
    headwear: parts('headwear'),
    accessories: parts('accessories'),
    tint: {
      layers: ['outfit'],
      method: 'ramp-swap',
      neutralRamp: [...NEUTRAL_RAMP],
    },
    tints: TINTS.map((t) => ({ id: t.id, name: t.name, hex: t.hex, ramp: [...t.ramp] })),
    effectSheet: {
      layout: 'horizontal-strip',
      origin: 'avatar-frame',
      note: 'Frame i sits at x = i * frameWidth. Looping sheets play at fps; one-shot sheets show frame min(frames - 1, floor(progress * frames)).',
    },
    auras: AURA_SHEETS.map((s) => ({ ...s })),
    effects: SPAWN_SHEETS.map((s) => ({ ...s })),
  };
}

export const charactersGenerator: AssetGenerator = {
  name: 'characters',
  run(ctx) {
    const keys = frameKeys();
    for (const id of BODY_TYPES) {
      for (const key of keys) {
        const { pieces, image } = renderBodyFrame(id, key);
        ctx.writePng(bodyFramePath(id, key.direction, key.animation, key.frame), image);
        for (const part of PARTS) {
          ctx.writePng(
            partFramePath(part.kind, part.id, id, key.direction, key.animation, key.frame),
            renderPartFrame(part, id, key, pieces),
          );
        }
      }
    }
    ctx.writeJson(PART_CATALOG_PATH, buildPartCatalog());
  },
};
