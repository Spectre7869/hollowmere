/**
 * Shared rig and layer renderer for character art (Req 29.4, 29.6, 29.7).
 *
 * Every Body_Type and every layered part is built from the same `Rig`: the
 * boxes of the head, torso, arms, hands, and legs for one direction and
 * animation frame. Parts read the rig of the Body_Type they are drawn for, so
 * a hat sits on the head and a sleeve covers the arm pixel for pixel.
 *
 * A layer is a list of pieces: shape masks painted with a 2–3 shade ramp from
 * one palette family, plus single detail pixels. Shading runs after the shape
 * is placed, so light always falls from the upper left: the top and left rim
 * of each shape takes the light shade and the bottom and right rim the dark
 * shade. Left-facing frames mirror the right-facing shapes and then shade
 * them, so mirrored frames keep the upper-left light.
 */
import { VOID_BLACK } from '@hollowmere/shared';
import type { Animation, Direction } from '../asset-inventory';
import { PixelImage } from '../png';

export const SIZE = 32;

/** Foot shadow alpha: `void-black` at 80/255 (31%), inside the 64–96 rule. */
export const SHADOW_ALPHA = 80;

/** Idle frames per direction (Req 29.6 allows 2–4) and walk frames (exactly 4). */
export const IDLE_FRAME_COUNT = 2;
export const WALK_FRAME_COUNT = 4;

/** Frame playback rates written to the part catalog. */
export const IDLE_FPS = 2;
export const WALK_FPS = 8;

export class Mask {
  readonly bits = new Uint8Array(SIZE * SIZE);

  static of(...parts: Mask[]): Mask {
    const m = new Mask();
    for (const p of parts) m.add(p);
    return m;
  }

  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < SIZE && y < SIZE && this.bits[y * SIZE + x] === 1;
  }

  set(x: number, y: number, on = true): this {
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) this.bits[y * SIZE + x] = on ? 1 : 0;
    return this;
  }

  rect(x: number, y: number, w: number, h: number, on = true): this {
    for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) this.set(px, py, on);
    return this;
  }

  /** Horizontal run from `x0` to `x1` inclusive on row `y`. */
  row(y: number, x0: number, x1: number, on = true): this {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, on);
    return this;
  }

  /**
   * A box with corners cut: `top[i]` pixels are removed from both ends of row
   * `i` from the top, `bottom[i]` from row `i` counted from the bottom.
   */
  box(b: Box, top: readonly number[] = [], bottom: readonly number[] = []): this {
    for (let i = 0; i < b.h; i++) {
      const cut = Math.max(top[i] ?? 0, bottom[b.h - 1 - i] ?? 0);
      if (b.w - 2 * cut > 0) this.row(b.y + i, b.x + cut, b.x + b.w - 1 - cut);
    }
    return this;
  }

  /** Pixels whose centers lie inside the ellipse. */
  ellipse(cx: number, cy: number, rx: number, ry: number, on = true): this {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, on);
      }
    }
    return this;
  }

  add(m: Mask): this {
    for (let i = 0; i < this.bits.length; i++) if (m.bits[i] === 1) this.bits[i] = 1;
    return this;
  }

  sub(m: Mask): this {
    for (let i = 0; i < this.bits.length; i++) if (m.bits[i] === 1) this.bits[i] = 0;
    return this;
  }

  /** Keeps only pixels also in `m`. */
  clip(m: Mask): this {
    for (let i = 0; i < this.bits.length; i++) if (m.bits[i] !== 1) this.bits[i] = 0;
    return this;
  }

  /** Keeps only rows `y0..y1` inclusive. */
  rows(y0: number, y1: number): this {
    for (let y = 0; y < SIZE; y++) if (y < y0 || y > y1) this.row(y, 0, SIZE - 1, false);
    return this;
  }

  clone(): Mask {
    const m = new Mask();
    m.bits.set(this.bits);
    return m;
  }

  mirror(): Mask {
    const m = new Mask();
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) m.set(x, y, this.has(SIZE - 1 - x, y));
    return m;
  }

  count(): number {
    let n = 0;
    for (const b of this.bits) n += b;
    return n;
  }
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A material ramp from one palette family: dark rim, base, optional light rim. */
export interface Ramp {
  dark: string;
  base: string;
  light?: string;
}

export type Px = readonly [x: number, y: number, hex: string, alpha?: number];

export type Piece =
  | {
      t: 'fill';
      m: Mask;
      r: Ramp;
      /** `rim` (default) shades the edges; `flat` paints only the base. */
      shade?: 'rim' | 'flat';
      alpha?: number;
      /** False keeps the piece out of the void-black outline (glows, mist). */
      outline?: boolean;
      /** Outline this piece even over `outlineSkip` (small held objects). */
      edge?: boolean;
    }
  | { t: 'px'; pts: readonly Px[] };

export const fillP = (
  m: Mask,
  r: Ramp,
  opts: Partial<Omit<Piece & { t: 'fill' }, 't' | 'm' | 'r'>> = {},
): Piece => ({
  t: 'fill',
  m,
  r,
  ...opts,
});
export const pxP = (pts: readonly Px[]): Piece => ({ t: 'px', pts });

export function mirrorPieces(pieces: readonly Piece[]): Piece[] {
  return pieces.map((p) =>
    p.t === 'fill'
      ? { ...p, m: p.m.mirror() }
      : { t: 'px', pts: p.pts.map(([x, y, hex, a]) => [SIZE - 1 - x, y, hex, a] as Px) },
  );
}

export interface RenderOptions {
  /** Draw the oval foot shadow under the layer (Body_Type frames only). */
  shadow?: ShadowShape;
  /** Pixels where the outline is not drawn (e.g. the body a part sits on). */
  outlineSkip?: Mask;
  outline?: boolean;
}

/** Rows of the foot shadow: `[y, x0, x1]`. */
export type ShadowShape = ReadonlyArray<readonly [y: number, x0: number, x1: number]>;

export const FOOT_SHADOW: ShadowShape = [
  [28, 12, 19],
  [29, 10, 21],
  [30, 11, 20],
];
/** A floating Body_Type casts a smaller shadow. */
export const FLOAT_SHADOW: ShadowShape = [
  [29, 11, 20],
  [30, 12, 19],
];

/** Union of the outlined fill pieces: the silhouette of a layer. */
export function silhouette(pieces: readonly Piece[]): Mask {
  const m = new Mask();
  for (const p of pieces) if (p.t === 'fill' && p.outline !== false) m.add(p.m);
  return m;
}

/** Every pixel a layer paints, outlined or not. */
export function coverage(pieces: readonly Piece[]): Mask {
  const m = new Mask();
  for (const p of pieces) {
    if (p.t === 'fill') m.add(p.m);
    else for (const [x, y] of p.pts) m.set(x, y);
  }
  return m;
}

export function renderPieces(pieces: readonly Piece[], opts: RenderOptions = {}): PixelImage {
  const img = new PixelImage(SIZE, SIZE);
  if (opts.shadow) {
    for (const [y, x0, x1] of opts.shadow)
      img.fillRect(x0, y, x1 - x0 + 1, 1, VOID_BLACK, SHADOW_ALPHA);
  }
  const painted = new Mask();
  for (const p of pieces) {
    if (p.t === 'px') {
      for (const [x, y, hex, a] of p.pts) {
        img.setPixel(x, y, hex, a ?? 255);
        painted.set(x, y);
      }
      continue;
    }
    const { m, r } = p;
    const alpha = p.alpha ?? 255;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (!m.has(x, y)) continue;
        let hex = r.base;
        if (p.shade !== 'flat') {
          if (!m.has(x + 1, y) || !m.has(x, y + 1)) hex = r.dark;
          else if (r.light !== undefined && (!m.has(x - 1, y) || !m.has(x, y - 1))) hex = r.light;
        }
        img.setPixel(x, y, hex, alpha);
        painted.set(x, y);
      }
    }
  }
  if (opts.outline !== false) {
    const sil = silhouette(pieces);
    const edges = new Mask();
    for (const p of pieces) if (p.t === 'fill' && p.edge === true) edges.add(p.m);
    const touches = (m: Mask, x: number, y: number): boolean =>
      m.has(x - 1, y) || m.has(x + 1, y) || m.has(x, y - 1) || m.has(x, y + 1);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (sil.has(x, y) || painted.has(x, y)) continue;
        const skip = opts.outlineSkip?.has(x, y) === true && !touches(edges, x, y);
        if (!skip && touches(sil, x, y)) img.setPixel(x, y, VOID_BLACK);
      }
    }
  }
  return img;
}

/** The view a frame is drawn in; `left` mirrors `right`. */
export type View = 'down' | 'up' | 'right';

export interface Rig {
  view: View;
  /** Vertical offset of head, torso, and arms for this frame (bob/breath). */
  b: number;
  /** -1, 0, or 1: which leg leads in a walk frame. */
  step: number;
  head: Box;
  torso: Box;
  /** Front view: [left, right] on screen. Side view: the one near arm. */
  arms: Box[];
  hands: Box[];
  /** Side view: the far leg comes first and is drawn darker. */
  legs: Array<Box & { far?: boolean }>;
  /** Ground row: the bottom row of a planted foot. */
  ground: number;
}

export interface FrameKey {
  direction: Direction;
  animation: Animation;
  frame: number;
}

export function frameKeys(): FrameKey[] {
  const keys: FrameKey[] = [];
  for (const direction of ['up', 'down', 'left', 'right'] as const) {
    for (let frame = 0; frame < IDLE_FRAME_COUNT; frame++)
      keys.push({ direction, animation: 'idle', frame });
    for (let frame = 0; frame < WALK_FRAME_COUNT; frame++)
      keys.push({ direction, animation: 'walk', frame });
  }
  return keys;
}

const WALK_STEP = [1, 0, -1, 0] as const;
const WALK_BOB = [0, -1, 0, -1] as const;
const IDLE_BOB = [0, 1] as const;

export const GROUND = 28;
export const HEAD_Y = 5;
export const TORSO_Y = 17;

/** Builds the rig for a frame. `left` frames use the `right` rig and are mirrored afterwards. */
export function makeRig(key: FrameKey): Rig {
  const view: View = key.direction === 'left' ? 'right' : key.direction;
  const walking = key.animation === 'walk';
  const b = walking ? (WALK_BOB[key.frame] ?? 0) : (IDLE_BOB[key.frame] ?? 0);
  const step = walking ? (WALK_STEP[key.frame] ?? 0) : 0;
  const head = { x: 9, y: HEAD_Y + b, w: 14, h: 12 };
  const legTop = TORSO_Y + 8 + b;
  const leg = (x: number, w: number, lifted: boolean, far?: boolean): Box & { far?: boolean } => {
    const bottom = GROUND - (lifted ? 1 : 0);
    return { x, y: legTop, w, h: bottom - legTop + 1, ...(far ? { far } : {}) };
  };
  if (view === 'right') {
    const ax = 14 - step;
    const legs =
      step === 0
        ? [leg(13, 5, false)]
        : step === 1
          ? [leg(12, 4, false, true), leg(16, 4, true)]
          : [leg(16, 4, false, true), leg(12, 4, true)];
    return {
      view,
      b,
      step,
      head,
      torso: { x: 11, y: TORSO_Y + b, w: 9, h: 8 },
      arms: [{ x: ax, y: TORSO_Y + 1 + b, w: 3, h: 5 }],
      hands: [{ x: ax, y: TORSO_Y + 6 + b, w: 3, h: 2 }],
      legs,
      ground: GROUND,
    };
  }
  const aL = step === -1 ? 1 : 0;
  const aR = step === 1 ? 1 : 0;
  return {
    view,
    b,
    step,
    head,
    torso: { x: 10, y: TORSO_Y + b, w: 12, h: 8 },
    arms: [
      { x: 8, y: TORSO_Y + 1 + b + aL, w: 2, h: 5 },
      { x: 22, y: TORSO_Y + 1 + b + aR, w: 2, h: 5 },
    ],
    hands: [
      { x: 8, y: TORSO_Y + 6 + b + aL, w: 2, h: 2 },
      { x: 22, y: TORSO_Y + 6 + b + aR, w: 2, h: 2 },
    ],
    legs: [leg(11, 4, step === -1), leg(17, 4, step === 1)],
    ground: GROUND,
  };
}

/** Standard rounded head shape. */
export const HEAD_TOP_CUTS = [3, 1, 1] as const;
export const HEAD_BOTTOM_CUTS = [2, 1] as const;
export function headMask(rig: Rig): Mask {
  return new Mask().box(rig.head, HEAD_TOP_CUTS, HEAD_BOTTOM_CUTS);
}

export const boxMask = (
  b: Box,
  top: readonly number[] = [],
  bottom: readonly number[] = [],
): Mask => new Mask().box(b, top, bottom);

/** Mask of several boxes. */
export const boxesMask = (boxes: readonly Box[]): Mask => {
  const m = new Mask();
  for (const b of boxes) m.box(b);
  return m;
};

/** Darker copy of a ramp, for far legs and shaded undersides. */
export const shadowed = (r: Ramp): Ramp => ({ dark: r.dark, base: r.dark });
