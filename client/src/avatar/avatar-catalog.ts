/**
 * The render side of the generated part catalog (`assets/characters/part-catalog.json`):
 * frame paths, animation timing, layer order, tint ramps, and aura sheets. The id lists are
 * validated by `parsePartCatalog` from `@hollowmere/shared`; this module adds what the
 * Avatar_Customizer preview and the World_Renderer need to draw the layers. Pure, so the
 * Phaser renderer (task 11.7) can reuse it.
 */
import {
  AURAS,
  err,
  ok,
  parsePartCatalog,
  type Aura,
  type BodyType,
  type PartCatalog,
  type Result,
} from '@hollowmere/shared';

/** Repository-relative path of the generated part catalog. */
export const PART_CATALOG_PATH = 'characters/part-catalog.json';

export const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export type AnimationName = 'idle' | 'walk';

/** Draw layers, bottom to top. `head` parts draw on the `headwear` layer. */
export const LAYER_NAMES = [
  'aura-under',
  'body',
  'outfit',
  'accessory',
  'headwear',
  'aura-over',
] as const;
export type LayerName = (typeof LAYER_NAMES)[number];

export interface AnimationInfo {
  frames: number;
  fps: number;
}

export interface BodyInfo {
  id: BodyType;
  name: string;
  path: string;
  /** Directory name used under each layered part (`{partPath}/{pathSegment}`). */
  pathSegment: string;
}

export interface PartInfo {
  id: string;
  name: string;
  path: string;
  tintable: boolean;
}

export interface TintInfo {
  id: string;
  name: string;
  hex: string;
  /** Replacement for the neutral ramp, dark to light. */
  ramp: readonly string[];
}

export interface AuraInfo {
  id: Aura;
  path: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  fps: number;
  layer: 'under' | 'over';
}

/** A one-shot spawn/despawn effect strip (rise-from-grave, fade-in, dissolve-into-mist). */
export interface EffectSheetInfo {
  id: string;
  path: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  layer: 'under' | 'over';
}

export interface AvatarRenderCatalog {
  /** The id lists, as validated by `parsePartCatalog`. */
  parts: PartCatalog;
  frameSize: number;
  animations: Readonly<Record<AnimationName, AnimationInfo>>;
  /** Template with `{path}`, `{direction}`, `{animation}`, `{frame}` placeholders. */
  framePath: string;
  /** Template with `{path}` and `{body}` placeholders for layered parts. */
  bodyPartPath: string;
  layerOrder: readonly LayerName[];
  bodies: readonly BodyInfo[];
  outfits: readonly PartInfo[];
  headwear: readonly PartInfo[];
  accessories: readonly PartInfo[];
  /** Layers the tint applies to. */
  tintLayers: readonly LayerName[];
  /** The neutral grey ramp in tintable art, dark to light. */
  neutralRamp: readonly string[];
  tints: readonly TintInfo[];
  auras: readonly AuraInfo[];
  /** Spawn/despawn effect strips; empty when the catalog lists none. */
  effects: readonly EffectSheetInfo[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);

function list<T>(value: unknown, key: string, read: (item: Obj) => T | null): Result<T[]> {
  if (!Array.isArray(value)) return err(key, `${key} must be an array`);
  const out: T[] = [];
  for (const item of value) {
    const parsed = isObj(item) ? read(item) : null;
    if (parsed === null) return err(key, `${key} has a malformed entry`);
    out.push(parsed);
  }
  return ok(out);
}

const readPart = (o: Obj): PartInfo | null =>
  isStr(o['id']) && isStr(o['name']) && isStr(o['path']) && typeof o['tintable'] === 'boolean'
    ? { id: o['id'], name: o['name'], path: o['path'], tintable: o['tintable'] }
    : null;

const readAnimation = (v: unknown): AnimationInfo | null =>
  isObj(v) && isCount(v['frames']) && (v['frames'] as number) > 0 && isCount(v['fps'])
    ? { frames: v['frames'] as number, fps: v['fps'] as number }
    : null;

const isLayer = (v: unknown): v is LayerName => (LAYER_NAMES as readonly unknown[]).includes(v);
const isRamp = (v: unknown, length: number): v is string[] =>
  Array.isArray(v) && v.length === length && v.every(isHex);

/** Parses and checks the generated part catalog JSON. */
export function parseAvatarRenderCatalog(value: unknown): Result<AvatarRenderCatalog> {
  const parts = parsePartCatalog(value);
  if (!parts.ok) return parts;
  const v = value as Obj;

  const frameSize = v['frameSize'];
  if (!isCount(frameSize) || frameSize === 0) return err('frameSize', 'frameSize must be > 0');
  const anims = isObj(v['animations']) ? v['animations'] : {};
  const idle = readAnimation(anims['idle']);
  const walk = readAnimation(anims['walk']);
  if (idle === null || walk === null) return err('animations', 'idle and walk are required');
  if (!isStr(v['framePath']) || !isStr(v['bodyPartPath'])) {
    return err('framePath', 'framePath and bodyPartPath are required');
  }
  const layerOrder = v['layerOrder'];
  if (
    !Array.isArray(layerOrder) ||
    layerOrder.length !== LAYER_NAMES.length ||
    !layerOrder.every(isLayer) ||
    new Set(layerOrder).size !== LAYER_NAMES.length
  ) {
    return err('layerOrder', 'layerOrder must list each layer once');
  }

  const bodies = list(v['bodies'], 'bodies', (o) =>
    isStr(o['id']) && isStr(o['name']) && isStr(o['path']) && isStr(o['pathSegment'])
      ? { id: o['id'] as BodyType, name: o['name'], path: o['path'], pathSegment: o['pathSegment'] }
      : null,
  );
  if (!bodies.ok) return bodies;
  const outfits = list(v['outfits'], 'outfits', readPart);
  if (!outfits.ok) return outfits;
  const headwear = list(v['headwear'], 'headwear', readPart);
  if (!headwear.ok) return headwear;
  const accessories = list(v['accessories'], 'accessories', readPart);
  if (!accessories.ok) return accessories;

  const tint = isObj(v['tint']) ? v['tint'] : {};
  const tintLayers = tint['layers'];
  if (!Array.isArray(tintLayers) || !tintLayers.every(isLayer)) {
    return err('tint', 'tint.layers must list draw layers');
  }
  const neutral = tint['neutralRamp'];
  if (!Array.isArray(neutral) || neutral.length === 0 || !neutral.every(isHex)) {
    return err('tint', 'tint.neutralRamp must list hex colors');
  }
  const tints = list(v['tints'], 'tints', (o) =>
    isStr(o['id']) && isStr(o['name']) && isHex(o['hex']) && isRamp(o['ramp'], neutral.length)
      ? { id: o['id'], name: o['name'], hex: o['hex'], ramp: o['ramp'] }
      : null,
  );
  if (!tints.ok) return tints;

  const auras = list(v['auras'], 'auras', (o): AuraInfo | null =>
    (AURAS as readonly unknown[]).includes(o['id']) &&
    isStr(o['path']) &&
    isCount(o['frameWidth']) &&
    isCount(o['frameHeight']) &&
    isCount(o['frames']) &&
    (o['frames'] as number) > 0 &&
    isCount(o['fps']) &&
    (o['layer'] === 'under' || o['layer'] === 'over')
      ? {
          id: o['id'] as Aura,
          path: o['path'],
          frameWidth: o['frameWidth'] as number,
          frameHeight: o['frameHeight'] as number,
          frames: o['frames'] as number,
          fps: o['fps'] as number,
          layer: o['layer'],
        }
      : null,
  );
  if (!auras.ok) return auras;

  const effects = list(v['effects'] ?? [], 'effects', (o): EffectSheetInfo | null =>
    isStr(o['id']) &&
    isStr(o['path']) &&
    isCount(o['frameWidth']) &&
    isCount(o['frameHeight']) &&
    isCount(o['frames']) &&
    (o['frames'] as number) > 0 &&
    (o['layer'] === 'under' || o['layer'] === 'over')
      ? {
          id: o['id'],
          path: o['path'],
          frameWidth: o['frameWidth'] as number,
          frameHeight: o['frameHeight'] as number,
          frames: o['frames'] as number,
          layer: o['layer'],
        }
      : null,
  );
  if (!effects.ok) return effects;

  return ok({
    parts: parts.value,
    frameSize,
    animations: { idle, walk },
    framePath: v['framePath'],
    bodyPartPath: v['bodyPartPath'],
    layerOrder,
    bodies: bodies.value,
    outfits: outfits.value,
    headwear: headwear.value,
    accessories: accessories.value,
    tintLayers,
    neutralRamp: neutral,
    tints: tints.value,
    auras: auras.value,
    effects: effects.value,
  });
}
