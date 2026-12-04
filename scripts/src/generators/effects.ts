/**
 * Effect generator (Req 29.8): the 6 Aura effects and the rise-from-grave,
 * fade-in, and dissolve-into-mist spawn/despawn effects.
 *
 * Sheet format (also listed in `characters/part-catalog.json`): every effect is
 * a horizontal strip of 32×32 frames, frame `i` at x = 32·i. Each frame shares
 * the Avatar frame origin, so the client draws it at the same top-left as the
 * Avatar's 32×32 frame. `layer` says whether it goes under or over the Avatar.
 * Auras loop at `fps`. Spawn/despawn effects play once over `durationMs`
 * (matching the client's `EFFECT_DURATION_MS`): show frame
 * `min(frames - 1, floor(progress · frames))`.
 *
 * Colors: the reserved candle-orange family is not used by Auras or spawn
 * effects (embers come from the pumpkin and autumn families). It is used only by
 * the Active_Speaker candle flame (`effects/candle-flame.png`), which carries
 * exactly that meaning. Ghostly cyan appears only in the wisps and cold-mist
 * Auras, which the art direction allows for spirit effects.
 *
 * Candle flame: a strip of 4 frames of 8×12 (frame `i` at x = 8·i), outlined in
 * `ember-red` with `candle-orange`, `candle-amber`, and a `flame-yellow` core.
 * The client loops it at `CANDLE_FLAME_SHEET.fps`; frame 0 is the upright pose
 * shown on its own (no flicker) in Lights_On_Mode. Drawn without the RNG, so the
 * other effects are unchanged.
 */
import {
  AUTUMN_GOLD,
  AUTUMN_RED,
  BONE_WHITE,
  BRUISED_PURPLE_DEEP,
  CANDLE_AMBER,
  CANDLE_ORANGE,
  DARK_WOOD,
  EMBER_RED,
  FLAME_YELLOW,
  GHOST_GLOW,
  GILT_GOLD,
  GHOSTLY_CYAN,
  LICHEN_GREEN,
  LILAC_ASH,
  MOSS_GREEN,
  OAK_BROWN,
  PARCHMENT,
  PUMPKIN_LIGHT,
  ROT_WOOD_DARK,
  SPIRIT_TEAL,
  SWAMP_GREEN,
  VOID_BLACK,
  WALL_SHADE,
  WALL_TOP,
} from '@hollowmere/shared';
import {
  AURAS,
  CANDLE_FLAME_EFFECT,
  auraEffectPath,
  spawnEffectPath,
  type AuraId,
} from '../asset-inventory';
import { blit, fillCircle } from '../draw';
import type { AssetGenerator } from '../generator';
import { PixelImage } from '../png';
import type { Rng } from '../rng';

export const EFFECT_FRAME_SIZE = 32;

export interface EffectSheet {
  id: string;
  path: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  /** `under` draws below the Avatar, `over` above it. */
  layer: 'under' | 'over';
  loop: boolean;
  /** Looping effects: playback rate. */
  fps?: number;
  /** One-shot effects: total length; pick the frame from progress. */
  durationMs?: number;
}

const AURA_FRAMES = 8;
const AURA_FPS = 8;

const AURA_LAYER: Record<AuraId, 'under' | 'over'> = {
  none: 'over',
  wisps: 'over',
  embers: 'over',
  coldMist: 'over',
  greenGlow: 'under',
  bats: 'over',
};

export const AURA_SHEETS: readonly EffectSheet[] = AURAS.map((id) => ({
  id,
  path: auraEffectPath(id),
  frameWidth: EFFECT_FRAME_SIZE,
  frameHeight: EFFECT_FRAME_SIZE,
  frames: id === 'none' ? 1 : AURA_FRAMES,
  layer: AURA_LAYER[id],
  loop: true,
  fps: id === 'none' ? 0 : AURA_FPS,
}));

const SPAWN_FRAMES = 8;
export const SPAWN_SHEETS: readonly EffectSheet[] = (
  [
    ['rise-from-grave', 1200],
    ['fade-in', 800],
    ['dissolve-into-mist', 1000],
  ] as const
).map(([id, durationMs]) => ({
  id,
  path: spawnEffectPath(id),
  frameWidth: EFFECT_FRAME_SIZE,
  frameHeight: EFFECT_FRAME_SIZE,
  frames: SPAWN_FRAMES,
  layer: 'over',
  loop: false,
  durationMs,
}));

type FrameDrawer = (img: PixelImage, f: number) => void;

function strip(frames: number, draw: FrameDrawer): PixelImage {
  const sheet = new PixelImage(EFFECT_FRAME_SIZE * frames, EFFECT_FRAME_SIZE);
  for (let f = 0; f < frames; f++) {
    const frame = new PixelImage(EFFECT_FRAME_SIZE, EFFECT_FRAME_SIZE);
    draw(frame, f);
    blit(sheet, frame, f * EFFECT_FRAME_SIZE, 0);
  }
  return sheet;
}

const TAU = Math.PI * 2;

function wisps(img: PixelImage, f: number): void {
  for (let i = 0; i < 3; i++) {
    const at = (t: number): [number, number] => {
      const a = TAU * (t / AURA_FRAMES + i / 3);
      return [Math.round(15 + 12 * Math.cos(a)), Math.round(17 + 5 * Math.sin(a))];
    };
    const [tx, ty] = at(f - 0.8);
    const [mx, my] = at(f - 0.4);
    const [x, y] = at(f);
    img.setPixel(tx, ty, SPIRIT_TEAL, 96);
    img.fillRect(mx, my, 2, 1, GHOSTLY_CYAN, 150);
    img.fillRect(x, y, 2, 2, GHOST_GLOW, 230);
    img.setPixel(x, y, BONE_WHITE, 230);
  }
}

function embers(rng: Rng): FrameDrawer {
  const sparks = Array.from({ length: 7 }, () => ({ x: rng.int(7, 24), phase: rng.int(0, 7) }));
  return (img, f) => {
    for (const s of sparks) {
      const t = (f + s.phase) % AURA_FRAMES;
      const y = 27 - t * 3;
      const x = s.x + (t % 4 === 3 ? 1 : 0);
      if (t < 3) img.fillRect(x, y, 2, 2, AUTUMN_GOLD, 230);
      else if (t < 6) img.fillRect(x, y, 1, 2, PUMPKIN_LIGHT, 200);
      else img.setPixel(x, y, AUTUMN_RED, 140);
    }
  };
}

function coldMist(img: PixelImage, f: number): void {
  const blobs = [8, 16, 24];
  blobs.forEach((bx, i) => {
    const dx = Math.round(2 * Math.sin(TAU * (f / AURA_FRAMES + i / 3)));
    const cx = bx + dx;
    const ellipse = (cy: number, rx: number, ry: number, hex: string, alpha: number): void => {
      for (let y = 22; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const ex = (x + 0.5 - cx) / rx;
          const ey = (y + 0.5 - cy) / ry;
          if (ex * ex + ey * ey <= 1) img.setPixel(x, y, hex, alpha);
        }
      }
    };
    ellipse(29.5, 5, 2, SPIRIT_TEAL, 64);
    ellipse(28.5, 4, 1.6, GHOST_GLOW, 96);
  });
}

function greenGlow(img: PixelImage, f: number): void {
  const pulse = [80, 100, 120, 140, 140, 120, 100, 80][f] ?? 100;
  for (let y = 24; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const ex = (x + 0.5 - 16) / 10;
      const ey = (y + 0.5 - 29) / 3;
      const d = ex * ex + ey * ey;
      if (d <= 1 && d > 0.6) img.setPixel(x, y, LICHEN_GREEN, pulse);
      else if (d <= 0.6) img.setPixel(x, y, MOSS_GREEN, 56);
    }
  }
  for (const [sx, phase] of [
    [9, 0],
    [22, 4],
  ] as const) {
    const t = (f + phase) % AURA_FRAMES;
    const y = 26 - t * 2;
    img.setPixel(sx, y, LICHEN_GREEN, 220 - t * 20);
    if (t < 4) img.setPixel(sx, y - 1, LICHEN_GREEN, 160);
  }
}

function bats(img: PixelImage, f: number): void {
  for (let i = 0; i < 2; i++) {
    const a = TAU * (f / AURA_FRAMES + i / 2);
    const cx = Math.round(14 + 11 * Math.cos(a));
    const cy = Math.round(6 + 3 * Math.sin(a));
    const up = (f + i) % 2 === 0;
    const wings = up
      ? [
          [-3, -1],
          [3, -1],
          [-2, 0],
          [-1, 0],
          [1, 0],
          [2, 0],
        ]
      : [
          [-2, 0],
          [-1, 0],
          [1, 0],
          [2, 0],
          [-3, 1],
          [3, 1],
        ];
    for (const [dx, dy] of wings) img.setPixel(cx + (dx ?? 0), cy + (dy ?? 0), BRUISED_PURPLE_DEEP);
    img.setPixel(cx, cy, VOID_BLACK);
    img.setPixel(cx, cy + 1, VOID_BLACK);
    img.setPixel(cx - 1, cy - 1, VOID_BLACK);
    img.setPixel(cx + 1, cy - 1, VOID_BLACK);
  }
}

function riseFromGrave(rng: Rng): FrameDrawer {
  const clods = Array.from({ length: 5 }, (_, i) => ({
    vx: (i - 2) * 1.6 + (rng.next() - 0.5),
    vy: 3 + rng.next() * 1.5,
  }));
  const blades = Array.from({ length: 4 }, (_, i) => ({ x: 7 + i * 5 + rng.int(0, 2) }));
  return (img, f) => {
    const alpha = [255, 255, 255, 255, 255, 220, 160, 96][f] ?? 255;
    const rx = Math.min(9, 5 + f);
    // dirt mound with a lit top and a dark rim
    for (let y = 25; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const ex = (x + 0.5 - 16) / rx;
        const ey = (y + 0.5 - 30) / 3;
        const d = ex * ex + ey * ey;
        if (d > 1) continue;
        const hex = d > 0.7 ? ROT_WOOD_DARK : y <= 28 ? OAK_BROWN : DARK_WOOD;
        img.setPixel(x, y, hex, alpha);
      }
    }
    if (f === 0) {
      for (let x = 12; x <= 19; x++) img.setPixel(x, 29 + (x % 2), ROT_WOOD_DARK);
    }
    for (const b of blades) {
      if (f < 1 || f > 6) continue;
      const lean = f % 2 === 0 ? 0 : 1;
      img.setPixel(b.x + lean, 26, MOSS_GREEN, alpha);
      img.setPixel(b.x, 27, SWAMP_GREEN, alpha);
    }
    if (f >= 1 && f <= 6) {
      const t = f;
      for (const c of clods) {
        const x = Math.round(15 + c.vx * t);
        const y = Math.round(26 - (c.vy * t - 0.55 * t * t));
        if (y < 31) img.fillRect(x, y, 2, 2, t < 4 ? OAK_BROWN : DARK_WOOD, alpha);
      }
    }
  };
}

function fadeIn(img: PixelImage, f: number): void {
  const r = 13 - f * 1.4;
  const size = f >= 6 ? 0 : 1;
  for (let i = 0; i < 4; i++) {
    const a = TAU * (i / 4) + f * 0.35;
    const x = Math.round(15.5 + r * Math.cos(a));
    const y = Math.round(16 + r * 0.8 * Math.sin(a));
    img.setPixel(x, y, BONE_WHITE);
    if (size > 0) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        img.setPixel(x + dx, y + dy, LILAC_ASH, 200);
      }
    }
  }
  if (f >= 4) {
    const alpha = [0, 0, 0, 0, 72, 56, 40, 24][f] ?? 0;
    fillCircle(img, 16, 18, 8, LILAC_ASH, alpha);
  }
}

function dissolveIntoMist(rng: Rng): FrameDrawer {
  const puffs = Array.from({ length: 6 }, (_, i) => ({
    x: 10 + i * 2.4 + rng.next() * 2,
    y: 14 + ((i * 5) % 12),
    drift: rng.next() - 0.5,
  }));
  return (img, f) => {
    const alpha = [96, 128, 160, 160, 140, 110, 80, 48][f] ?? 0;
    const r = 1.5 + f * 0.4;
    for (const p of puffs) {
      const cx = p.x + p.drift * f;
      const cy = p.y - f * 1.5;
      fillCircle(img, cx, cy + 1, r, WALL_SHADE, Math.round(alpha * 0.7));
      fillCircle(img, cx, cy, r * 0.8, WALL_TOP, alpha);
    }
  };
}

/** The Active_Speaker flame strip; the client mirrors these numbers in `speaker-flame.ts`. */
export const CANDLE_FLAME_SHEET = {
  path: CANDLE_FLAME_EFFECT,
  frameWidth: 8,
  frameHeight: 12,
  frames: 4,
  fps: 8,
} as const;

/** The lower body every flame frame shares: a wide amber belly with a yellow core. */
const FLAME_BODY = [
  '.roaaor.',
  '.roaaor.',
  '.rayyar.',
  '.rayyar.',
  '.rayyar.',
  '.roaaor.',
  '..roor..',
  '...rr...',
];

/** The tip of each frame: upright, leaning right, stretched, leaning left. */
const FLAME_TIPS = [
  ['...r....', '...rr...', '..rorr..', '..roor..'],
  ['....r...', '....rr..', '...ror..', '..rooor.'],
  ['...rr...', '...ror..', '..roor..', '..roar..'],
  ['..r.....', '..rr....', '..ror...', '.rooor..'],
];

const FLAME_COLORS: Readonly<Record<string, string>> = {
  r: EMBER_RED,
  o: CANDLE_ORANGE,
  a: CANDLE_AMBER,
  y: FLAME_YELLOW,
};

export function candleFlameStrip(): PixelImage {
  const { frameWidth, frameHeight, frames } = CANDLE_FLAME_SHEET;
  const sheet = new PixelImage(frameWidth * frames, frameHeight);
  FLAME_TIPS.forEach((tip, f) => {
    [...tip, ...FLAME_BODY].forEach((row, y) => {
      for (let x = 0; x < frameWidth; x++) {
        const hex = FLAME_COLORS[row.charAt(x)];
        if (hex !== undefined) sheet.setPixel(f * frameWidth + x, y, hex);
      }
    });
  });
  return sheet;
}

/**
 * Knock indicator (Req 55.4): three 32×32 frames side by side (96×32), drawn
 * without the RNG. Each frame is a `parchment` flash inside two `gilt-gold`
 * knuckle rings, every edge outlined in `void-black`. The rings grow outward
 * from frame 0 to frame 2; frame 0 is the complete static form that
 * Lights_On_Mode shows on its own. Uses no candle-orange or ghostly-cyan colors.
 */
export const KNOCK_EFFECT_PATH = 'effects/knock.png';
export const KNOCK_FRAMES = 3;
/** Inner and outer ring radii (pixels from the frame center) for each frame. */
const KNOCK_RINGS: ReadonlyArray<readonly [number, number]> = [
  [4.5, 9.5],
  [6, 11.5],
  [7.5, 13],
];

export function knockStrip(): PixelImage {
  return strip(KNOCK_FRAMES, (img, f) => {
    const [inner, outer] = KNOCK_RINGS[f] ?? KNOCK_RINGS[0]!;
    for (let y = 0; y < EFFECT_FRAME_SIZE; y++) {
      for (let x = 0; x < EFFECT_FRAME_SIZE; x++) {
        const d = Math.hypot(x + 0.5 - 16, y + 0.5 - 16);
        const gap = Math.min(Math.abs(d - inner), Math.abs(d - outer));
        if (gap <= 1) img.setPixel(x, y, GILT_GOLD);
        else if (gap <= 2) img.setPixel(x, y, VOID_BLACK);
        else if (d < outer - 2) img.setPixel(x, y, PARCHMENT);
      }
    }
  });
}

/** Builds every effect sheet keyed by asset path. Uses `rng` for particle placement. */
export function buildEffects(rng: Rng): Map<string, PixelImage> {
  const out = new Map<string, PixelImage>();
  const drawers: Record<AuraId, FrameDrawer> = {
    none: () => undefined,
    wisps,
    embers: embers(rng),
    coldMist,
    greenGlow,
    bats,
  };
  for (const sheet of AURA_SHEETS)
    out.set(sheet.path, strip(sheet.frames, drawers[sheet.id as AuraId]));
  const spawn: Record<string, FrameDrawer> = {
    'rise-from-grave': riseFromGrave(rng),
    'fade-in': fadeIn,
    'dissolve-into-mist': dissolveIntoMist(rng),
  };
  for (const sheet of SPAWN_SHEETS)
    out.set(sheet.path, strip(sheet.frames, spawn[sheet.id] as FrameDrawer));
  out.set(CANDLE_FLAME_SHEET.path, candleFlameStrip());
  out.set(KNOCK_EFFECT_PATH, knockStrip());
  return out;
}

export const effectsGenerator: AssetGenerator = {
  name: 'effects',
  run(ctx) {
    for (const [path, img] of buildEffects(ctx.rng)) ctx.writePng(path, img);
  },
};
