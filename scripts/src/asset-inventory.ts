/**
 * Required-asset inventory (Req 29.4, 29.6–29.9) and the file naming that the
 * Asset_Generator writes to and the asset check script verifies.
 *
 * Character art is stored as one 32×32 PNG per animation frame:
 * - Body_Type frames: `characters/bodies/{body}/{direction}-{animation}-{frame}.png`
 * - Layered parts:    `characters/{kind}/{partId}/{body}/{direction}-{animation}-{frame}.png`
 *   where `kind` is `outfits`, `headwear`, or `accessories`. Each part supplies
 *   the same frames as the Body_Type it is drawn over, on the same frame origin.
 *
 * Effects (any size, usually a strip of frames):
 * - Auras:          `effects/auras/{aura}.png`
 * - Spawn/despawn:  `effects/rise-from-grave.png`, `effects/fade-in.png`,
 *                   `effects/dissolve-into-mist.png`
 * - Active_Speaker: `effects/candle-flame.png` (8×12 frames)
 *
 * Path segments are kebab-case, so camelCase ids (`plagueDoctor`, `coldMist`)
 * map to `plague-doctor` and `cold-mist` via `toPathSegment`.
 */
import { GLYPH_SIZE, ICON_ASSETS, PHASE1_ICON_ASSETS } from './generators/icons';
import { PHASE1_SOUND_ASSETS, SOUND_ASSETS } from './generators/sounds';
import { NAME_PLATE_HEIGHT, NAME_PLATE_WIDTH } from './generators/ui-chrome';

/** Tile images and character frames must be exactly this size (Req 29.4). */
export const FRAME_SIZE = 32;

export const BODY_TYPES = [
  'bedsheet',
  'skeleton',
  'zombie',
  'vampire',
  'witch',
  'plagueDoctor',
  'porcelainDoll',
  'headlessGentleman',
] as const;
export type BodyTypeId = (typeof BODY_TYPES)[number];

export const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const IDLE_FRAMES_MIN = 2;
export const IDLE_FRAMES_MAX = 4;
export const WALK_FRAMES = 4;

export const PART_KINDS = ['outfits', 'headwear', 'accessories'] as const;
export type PartKind = (typeof PART_KINDS)[number];
export const MIN_PARTS_PER_KIND = 6;

export const AURAS = ['none', 'wisps', 'embers', 'coldMist', 'greenGlow', 'bats'] as const;
export type AuraId = (typeof AURAS)[number];

export const SPAWN_EFFECTS = ['rise-from-grave', 'fade-in', 'dissolve-into-mist'] as const;

/** Required icon files (Req 29.9); the icons generator owns the list. */
export const REQUIRED_ICONS: readonly string[] = ICON_ASSETS;

/** Required pre-generated sound files (Req 28.2, 29.1); the sounds generator owns the list. */
export const REQUIRED_SOUNDS: readonly string[] = SOUND_ASSETS;

/** Name_Plate texture path (Req 55.3); must be listed by the ui-chrome generator. */
export const NAME_PLATE_PATH = 'ui/name-plate.png';

/**
 * Knock indicator strip (Req 55.4): three 32×32 frames side by side. The path
 * matches `KNOCK_EFFECT_PATH` in the effects generator, which is not imported
 * here because it imports this module.
 */
export const KNOCK_EFFECT_ASSET = 'effects/knock.png';
export const KNOCK_EFFECT_SIZE = { width: 96, height: 32 } as const;

/**
 * Phase-1 PNGs with an exact required size (Req 55.1–55.4): the six reaction
 * icons and nine glyphs at 16×16, the Name_Plate at 24×12, the knock strip at 96×32.
 */
export const REQUIRED_PHASE1_IMAGES: ReadonlyMap<string, { width: number; height: number }> =
  new Map<string, { width: number; height: number }>([
    ...PHASE1_ICON_ASSETS.map((p): [string, { width: number; height: number }] => [
      p,
      { width: GLYPH_SIZE, height: GLYPH_SIZE },
    ]),
    [NAME_PLATE_PATH, { width: NAME_PLATE_WIDTH, height: NAME_PLATE_HEIGHT }],
    [KNOCK_EFFECT_ASSET, KNOCK_EFFECT_SIZE],
  ]);

/** Phase-1 sound files (Req 55.5) and the peak sample cap they must stay under (40% of full scale). */
export const REQUIRED_PHASE1_SOUNDS: readonly string[] = PHASE1_SOUND_ASSETS;
export const PHASE1_SOUND_MAX_PEAK = 0.4;

export type Animation = 'idle' | 'walk';

/** `plagueDoctor` → `plague-doctor`. */
export function toPathSegment(id: string): string {
  return id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

export function bodyDir(body: BodyTypeId): string {
  return `characters/bodies/${toPathSegment(body)}`;
}

export function partKindDir(kind: PartKind): string {
  return `characters/${kind}`;
}

export function partDir(kind: PartKind, partId: string, body: BodyTypeId): string {
  return `${partKindDir(kind)}/${partId}/${toPathSegment(body)}`;
}

export function frameFile(direction: Direction, animation: Animation, frame: number): string {
  return `${direction}-${animation}-${frame}.png`;
}

export function bodyFramePath(
  body: BodyTypeId,
  direction: Direction,
  animation: Animation,
  frame: number,
): string {
  return `${bodyDir(body)}/${frameFile(direction, animation, frame)}`;
}

export function partFramePath(
  kind: PartKind,
  partId: string,
  body: BodyTypeId,
  direction: Direction,
  animation: Animation,
  frame: number,
): string {
  return `${partDir(kind, partId, body)}/${frameFile(direction, animation, frame)}`;
}

export function auraEffectPath(aura: AuraId): string {
  return `effects/auras/${toPathSegment(aura)}.png`;
}

export function spawnEffectPath(effect: (typeof SPAWN_EFFECTS)[number]): string {
  return `effects/${effect}.png`;
}

/** The Active_Speaker candle flame drawn above speaking Avatars (Req 17.4, 17.9). */
export const CANDLE_FLAME_EFFECT = 'effects/candle-flame.png';

/** Every required effect file (Req 29.8), plus the Active_Speaker flame. */
export const REQUIRED_EFFECTS: readonly string[] = [
  ...AURAS.map(auraEffectPath),
  ...SPAWN_EFFECTS.map(spawnEffectPath),
  CANDLE_FLAME_EFFECT,
];

/** True for assets that must be exactly 32×32 (Req 29.4): Tiles and character frames. */
export function mustBeFrameSized(path: string): boolean {
  return path.endsWith('.png') && (path.startsWith('tiles/') || path.startsWith('characters/'));
}
