/**
 * The 8 Body_Types (Req 3.2, 29.6), drawn as Halloween costumes on a cheerful
 * office crowd in the Hollowmere Office style (art-direction.md): `void-black`
 * outlines, 2–3 shade ramps from one palette family per material, light from
 * the upper left, and the oval foot shadow.
 *
 * Each body builds its pieces for the `down`, `up`, and `right` views of a
 * `Rig`; `left` mirrors `right` and is shaded after mirroring.
 */
import {
  AUTUMN_GOLD,
  AUTUMN_RED,
  AUTUMN_RUST,
  BIRCH,
  BIRCH_DARK,
  BIRCH_LIGHT,
  BIRCH_PALE,
  BLOOD_RED,
  BONE,
  BONE_WHITE,
  BRUISED_PURPLE_DEEP,
  CANDY_PINK,
  CHARCOAL,
  DARK_WOOD,
  DUSK_BLUE,
  GHOST_GLOW,
  GHOSTLY_CYAN,
  GILT_GOLD,
  GLASS_LIGHT,
  HEATHER_PURPLE,
  IRON_DARK,
  IRON_GREY,
  LEAF,
  LEAF_DEEP,
  LEAF_LIGHT,
  LICHEN_GREEN,
  MAGENTA,
  MIDNIGHT_BLUE,
  MIDNIGHT_DEEP,
  MOSS_GREEN,
  OAK_BROWN,
  PARCHMENT,
  PARCHMENT_SHADOW,
  PLUM,
  PLUM_DEEP,
  ROT_WOOD_DARK,
  SKY_BLUE,
  SLATE,
  STEEL,
  STONE_GREY,
  SWAMP_DEEP,
  SWAMP_GREEN,
  TEAL_CARPET,
  TEAL_CARPET_DEEP,
  TEAL_CARPET_LIGHT,
  VOID_BLACK,
  WALL_FACE,
  WALL_SHADE,
  WALL_TOP,
  WAX_RED,
} from '@hollowmere/shared';
import type { BodyTypeId } from '../asset-inventory';
import {
  FLOAT_SHADOW,
  FOOT_SHADOW,
  Mask,
  boxMask,
  fillP,
  headMask,
  pxP,
  shadowed,
  type Box,
  type Piece,
  type Px,
  type Ramp,
  type Rig,
  type ShadowShape,
} from './character-rig';

export const RAMPS = {
  sheet: { dark: WALL_SHADE, base: WALL_TOP },
  bone: { dark: PARCHMENT_SHADOW, base: BONE, light: BONE_WHITE },
  porcelain: { dark: PARCHMENT, base: BONE_WHITE },
  zombie: { dark: SWAMP_GREEN, base: MOSS_GREEN, light: LICHEN_GREEN },
  pale: { dark: WALL_SHADE, base: WALL_FACE, light: WALL_TOP },
  skin: { dark: BIRCH, base: BIRCH_LIGHT, light: BIRCH_PALE },
  hairBlack: { dark: MIDNIGHT_DEEP, base: MIDNIGHT_BLUE, light: DUSK_BLUE },
  hairGreen: { dark: LEAF_DEEP, base: LEAF, light: LEAF_LIGHT },
  hairAuburn: { dark: AUTUMN_RUST, base: AUTUMN_RED, light: AUTUMN_GOLD },
  hairBrown: { dark: ROT_WOOD_DARK, base: DARK_WOOD, light: OAK_BROWN },
  black: { dark: CHARCOAL, base: SLATE, light: STEEL },
  shoe: { dark: VOID_BLACK, base: CHARCOAL },
  jeans: { dark: MIDNIGHT_BLUE, base: DUSK_BLUE },
  iron: { dark: IRON_DARK, base: IRON_GREY, light: STONE_GREY },
  leather: { dark: ROT_WOOD_DARK, base: DARK_WOOD, light: OAK_BROWN },
  tan: { dark: BIRCH_DARK, base: BIRCH, light: BIRCH_LIGHT },
  waistcoat: { dark: BLOOD_RED, base: WAX_RED },
  dress: { dark: PLUM_DEEP, base: PLUM, light: MAGENTA },
  pink: { dark: MAGENTA, base: CANDY_PINK },
  coat: { dark: TEAL_CARPET_DEEP, base: TEAL_CARPET, light: TEAL_CARPET_LIGHT },
  stocking: { dark: BRUISED_PURPLE_DEEP, base: HEATHER_PURPLE },
  wisp: { dark: GHOSTLY_CYAN, base: GHOST_GLOW },
} as const satisfies Record<string, Ramp>;

/** Where a body's eyes are, in head-box coordinates, for glasses and faces. */
export interface EyeSpot {
  /** Front view: left eye offset from the head box; the right eye mirrors it. */
  front: Box;
  /** Right-facing side view: the visible eye. */
  side: Box;
}

const DEFAULT_EYES: EyeSpot = {
  front: { x: 3, y: 6, w: 2, h: 3 },
  side: { x: 10, y: 6, w: 2, h: 3 },
};

export interface BodySpec {
  id: BodyTypeId;
  name: string;
  floating: boolean;
  eyes: EyeSpot;
  build(rig: Rig): Piece[];
}

// ---- shared helpers ----

/** Absolute boxes of the eyes for a rig: front view gives two, side view one. */
export function eyeBoxes(rig: Rig, eyes: EyeSpot): Box[] {
  const { x: hx, y: hy, w: hw } = rig.head;
  if (rig.view === 'up') return [];
  if (rig.view === 'right') {
    const e = eyes.side;
    return [{ x: hx + e.x, y: hy + e.y, w: e.w, h: e.h }];
  }
  const e = eyes.front;
  return [
    { x: hx + e.x, y: hy + e.y, w: e.w, h: e.h },
    { x: hx + hw - e.x - e.w, y: hy + e.y, w: e.w, h: e.h },
  ];
}

const rectPx = (b: Box, hex: string): Px[] => {
  const out: Px[] = [];
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) out.push([x, y, hex]);
  return out;
};

/** Dark eyes with a top-left glint. */
function eyes(rig: Rig, spot: EyeSpot, glint = true, hex: string = VOID_BLACK): Piece {
  const pts: Px[] = [];
  for (const b of eyeBoxes(rig, spot)) {
    pts.push(...rectPx(b, hex));
    if (glint) pts.push([b.x, b.y, BONE_WHITE]);
  }
  return pxP(pts);
}

function legs(rig: Rig, leg: Ramp, shoe: Ramp, thin = false): Piece[] {
  const out: Piece[] = [];
  for (const l of rig.legs) {
    const lr = l.far ? shadowed(leg) : leg;
    const sr = l.far ? shadowed(shoe) : shoe;
    const x = thin ? l.x + 1 : l.x;
    const w = thin ? 2 : l.w;
    const shoeTop = l.y + l.h - 2;
    out.push(fillP(new Mask().rect(x, l.y, w, shoeTop - l.y), lr));
    const sw = thin ? 3 : rig.view === 'right' ? l.w + 1 : l.w;
    out.push(fillP(new Mask().rect(x, shoeTop, sw, 2), sr));
  }
  return out;
}

const torsoMask = (rig: Rig): Mask => boxMask(rig.torso, [1]);

/** A skirt or robe hem from the torso bottom down to `bottom`, flaring by `flare`. */
function skirtMask(rig: Rig, bottom: number, flare: number): Mask {
  const t = rig.torso;
  const m = new Mask();
  const top = t.y + t.h;
  for (let y = top; y <= bottom; y++) {
    const grow = Math.min(
      flare,
      Math.floor(((y - top + 1) * flare) / Math.max(1, bottom - top + 1)) + 1,
    );
    m.row(y, t.x - grow, t.x + t.w - 1 + grow);
  }
  return m;
}

function arms(rig: Rig, sleeve: Ramp, hand: Ramp): Piece[] {
  return [
    fillP(Mask.of(...rig.arms.map((a) => boxMask(a))), sleeve),
    fillP(Mask.of(...rig.hands.map((h) => boxMask(h))), hand, { shade: 'flat' }),
  ];
}

/** Hair: covers the top `rows` of the head plus extra masks. */
function hairTop(rig: Rig, rows: number): Mask {
  const { y } = rig.head;
  return headMask(rig).rows(y, y + rows - 1);
}

/** Back half of the head in the side view (the side away from the face). */
function hairBack(rig: Rig, toX: number, toRow: number): Mask {
  const { x, y } = rig.head;
  const m = headMask(rig).rows(y, y + toRow);
  for (let px = x + toX + 1; px < 32; px++)
    for (let py = y + 3; py < 32; py++) m.set(px, py, false);
  return m;
}

const mouth = (x0: number, x1: number, y: number, hex: string = VOID_BLACK): Px[] => {
  const out: Px[] = [];
  for (let x = x0; x <= x1; x++) out.push([x, y, hex]);
  return out;
};

// ---- bodies ----

function bedsheet(rig: Rig): Piece[] {
  const { x: hx, y: hy } = rig.head;
  const t = rig.torso;
  const hem = 26 + rig.b;
  const phase = (rig.step + 2 + rig.b) & 1;
  const sheet = headMask(rig);
  const side = rig.view === 'right';
  for (let y = hy + 9; y <= hem; y++) {
    const widen = y >= t.y + 2 ? 1 : 0;
    const x0 = (side ? 10 : 9) - widen - (side && y >= t.y + 4 ? 1 : 0);
    const x1 = (side ? 21 : 22) + widen;
    sheet.row(y, x0, x1);
  }
  // scalloped hem that ripples between frames
  const x0 = side ? 8 : 8;
  for (let x = x0; x <= 23; x++) if (((x + phase) >> 1) % 2 === 0) sheet.set(x, hem, false);
  const pieces: Piece[] = [fillP(sheet, RAMPS.sheet)];
  const folds: Px[] = [];
  if (rig.view !== 'right') {
    for (let y = t.y + 2; y < hem - 1; y++) folds.push([12, y, WALL_FACE], [19, y, WALL_FACE]);
  } else {
    for (let y = t.y + 2; y < hem - 1; y++) folds.push([13, y, WALL_FACE]);
  }
  pieces.push(pxP(folds));
  if (rig.view === 'down') {
    pieces.push(eyes(rig, DEFAULT_EYES, false));
    pieces.push(pxP([...rectPx({ x: hx + 6, y: hy + 10, w: 2, h: 1 }, VOID_BLACK)]));
  } else if (rig.view === 'right') {
    pieces.push(eyes(rig, DEFAULT_EYES, false));
    pieces.push(pxP([[hx + 12, hy + 10, VOID_BLACK]]));
  }
  return pieces;
}

const SKULL_EYES: EyeSpot = {
  front: { x: 2, y: 5, w: 3, h: 3 },
  side: { x: 9, y: 5, w: 3, h: 3 },
};

function skeleton(rig: Rig): Piece[] {
  const { x: hx, y: hy } = rig.head;
  const t = rig.torso;
  const pieces: Piece[] = [...legs(rig, RAMPS.bone, RAMPS.bone, true)];
  // ribcage: a bone box with dark gaps between the ribs
  const cage = boxMask({ x: t.x + 1, y: t.y, w: t.w - 2, h: t.h - 1 }, [1]);
  if (rig.view === 'right') cage.clip(torsoMask(rig));
  pieces.push(fillP(cage, RAMPS.bone));
  const gaps: Px[] = [];
  const spine = rig.view === 'right' ? -1 : 15;
  for (const gy of [t.y + 2, t.y + 4]) {
    for (let x = t.x + 2; x <= t.x + t.w - 3; x++) {
      if (x !== spine && x !== spine + 1) gaps.push([x, gy, CHARCOAL]);
    }
  }
  // pelvis
  const pelvis = new Mask().rect(t.x + 2, t.y + t.h - 1, t.w - 4, 1);
  pieces.push(pxP(gaps), fillP(pelvis, RAMPS.bone, { shade: 'flat' }));
  // thin arm bones
  const bones = Mask.of(
    ...rig.arms.map((a) => boxMask({ x: a.x + (a.w > 2 ? 1 : 0), y: a.y, w: 2, h: a.h })),
  );
  pieces.push(fillP(bones, RAMPS.bone));
  pieces.push(fillP(Mask.of(...rig.hands.map((h) => boxMask(h))), RAMPS.bone, { shade: 'flat' }));
  // skull with a narrower jaw
  const skull = new Mask().box(rig.head, [3, 1, 1], [3, 2, 1]);
  pieces.push(fillP(skull, RAMPS.bone));
  if (rig.view === 'down') {
    pieces.push(eyes(rig, SKULL_EYES, false));
    pieces.push(
      pxP([
        [hx + 6, hy + 8, VOID_BLACK],
        [hx + 7, hy + 8, VOID_BLACK],
        ...mouth(hx + 4, hx + 9, hy + 10, PARCHMENT_SHADOW),
        [hx + 5, hy + 10, VOID_BLACK],
        [hx + 8, hy + 10, VOID_BLACK],
      ]),
    );
  } else if (rig.view === 'right') {
    pieces.push(eyes(rig, SKULL_EYES, false));
    pieces.push(
      pxP([
        [hx + 13, hy + 8, VOID_BLACK],
        ...mouth(hx + 10, hx + 12, hy + 10, PARCHMENT_SHADOW),
        [hx + 11, hy + 10, VOID_BLACK],
      ]),
    );
  }
  return pieces;
}

function zombie(rig: Rig): Piece[] {
  const { x: hx, y: hy } = rig.head;
  const t = rig.torso;
  const pieces: Piece[] = [...legs(rig, RAMPS.jeans, RAMPS.leather)];
  const shirt = torsoMask(rig);
  // ragged hem
  for (let x = t.x + 1; x < t.x + t.w; x += 3) shirt.set(x, t.y + t.h - 1, false);
  pieces.push(fillP(shirt, RAMPS.tan));
  pieces.push(
    pxP([
      [t.x + 3, t.y + 3, BIRCH_DARK],
      [t.x + 4, t.y + 4, BIRCH_DARK],
    ]),
  );
  // short sleeves, green arms
  pieces.push(...arms(rig, RAMPS.zombie, RAMPS.zombie));
  pieces.push(fillP(Mask.of(...rig.arms.map((a) => boxMask({ ...a, h: 2 }))), RAMPS.tan));
  pieces.push(fillP(headMask(rig), RAMPS.zombie));
  if (rig.view === 'up') {
    const hair = hairTop(rig, 9);
    pieces.push(fillP(hair, RAMPS.hairBrown));
    return pieces;
  }
  const tufts = new Mask().set(hx + 5, hy - 1).set(hx + 9, hy - 1);
  if (rig.view === 'down') {
    const hair = hairTop(rig, 3).add(tufts);
    hair
      .row(hy + 3, hx + 1, hx + 3)
      .row(hy + 3, hx + 7, hx + 9)
      .set(hx + 12, hy + 3);
    pieces.push(fillP(hair, RAMPS.hairBrown));
    pieces.push(
      pxP([
        // mismatched eyes: pale with dark pupils
        ...rectPx({ x: hx + 3, y: hy + 6, w: 2, h: 2 }, BONE_WHITE),
        [hx + 4, hy + 7, VOID_BLACK],
        ...rectPx({ x: hx + 9, y: hy + 6, w: 2, h: 2 }, BONE_WHITE),
        [hx + 9, hy + 6, VOID_BLACK],
        // crooked mouth and a stitched scar
        ...mouth(hx + 5, hx + 7, hy + 10),
        [hx + 8, hy + 9, VOID_BLACK],
        ...mouth(hx + 9, hx + 11, hy + 4, SWAMP_DEEP),
        [hx + 10, hy + 3, SWAMP_DEEP],
        [hx + 10, hy + 5, SWAMP_DEEP],
      ]),
    );
  } else {
    const hair = hairBack(rig, 6, 8).add(hairTop(rig, 3)).add(tufts);
    pieces.push(fillP(hair, RAMPS.hairBrown));
    pieces.push(
      pxP([
        ...rectPx({ x: hx + 10, y: hy + 6, w: 2, h: 2 }, BONE_WHITE),
        [hx + 11, hy + 7, VOID_BLACK],
        ...mouth(hx + 11, hx + 12, hy + 10),
      ]),
    );
  }
  return pieces;
}

function vampire(rig: Rig): Piece[] {
  const { x: hx, y: hy } = rig.head;
  const t = rig.torso;
  const pieces: Piece[] = [...legs(rig, RAMPS.black, RAMPS.shoe)];
  pieces.push(fillP(torsoMask(rig), RAMPS.waistcoat));
  if (rig.view === 'down') {
    pieces.push(
      pxP([
        ...rectPx({ x: 15, y: t.y, w: 2, h: 4 }, BONE_WHITE),
        [14, t.y, VOID_BLACK],
        [17, t.y, VOID_BLACK],
        [15, t.y + 5, GILT_GOLD],
        [16, t.y + 5, GILT_GOLD],
      ]),
    );
  } else if (rig.view === 'right') {
    pieces.push(pxP(rectPx({ x: t.x + t.w - 2, y: t.y, w: 1, h: 4 }, BONE_WHITE)));
  }
  pieces.push(...arms(rig, RAMPS.black, RAMPS.pale));
  pieces.push(fillP(headMask(rig), RAMPS.pale));
  if (rig.view === 'up') {
    pieces.push(fillP(hairTop(rig, 10), RAMPS.hairBlack));
    return pieces;
  }
  if (rig.view === 'down') {
    const hair = hairTop(rig, 4);
    hair.row(hy + 4, hx + 6, hx + 7); // widow's peak
    hair.rect(hx, hy + 3, 2, 4).rect(hx + 12, hy + 3, 2, 4);
    hair.row(hy + 3, hx + 5, hx + 8, false);
    pieces.push(fillP(hair.clip(headMask(rig)), RAMPS.hairBlack));
    pieces.push(eyes(rig, DEFAULT_EYES));
    pieces.push(
      pxP([
        ...mouth(hx + 5, hx + 8, hy + 10),
        [hx + 5, hy + 11, BONE_WHITE],
        [hx + 8, hy + 11, BONE_WHITE],
      ]),
    );
  } else {
    pieces.push(fillP(hairBack(rig, 7, 8).add(hairTop(rig, 3)), RAMPS.hairBlack));
    pieces.push(eyes(rig, DEFAULT_EYES));
    pieces.push(pxP([...mouth(hx + 11, hx + 12, hy + 10), [hx + 12, hy + 11, BONE_WHITE]]));
  }
  return pieces;
}

function witch(rig: Rig): Piece[] {
  const { x: hx, y: hy } = rig.head;
  const pieces: Piece[] = [];
  // striped stockings: base purple with void-black stripes
  for (const p of legs(rig, RAMPS.stocking, RAMPS.shoe)) pieces.push(p);
  const stripes: Px[] = [];
  for (const l of rig.legs) {
    for (let y = l.y + 1; y < l.y + l.h - 2; y += 2) {
      for (let x = l.x; x < l.x + l.w; x++) stripes.push([x, y, VOID_BLACK]);
    }
  }
  pieces.push(pxP(stripes));
  pieces.push(fillP(torsoMask(rig).add(skirtMask(rig, 26, 2)), RAMPS.dress));
  pieces.push(...arms(rig, RAMPS.dress, RAMPS.skin));
  // long hair hangs behind the head in the front view
  if (rig.view === 'down') {
    pieces.push(
      fillP(new Mask().rect(hx - 1, hy + 4, 3, 10).rect(hx + 12, hy + 4, 3, 10), RAMPS.hairGreen),
    );
  }
  pieces.push(fillP(headMask(rig), RAMPS.skin));
  if (rig.view === 'up') {
    pieces.push(fillP(hairTop(rig, 12).add(new Mask().rect(hx, hy + 11, 14, 3)), RAMPS.hairGreen));
    return pieces;
  }
  if (rig.view === 'down') {
    const bangs = hairTop(rig, 4);
    bangs.row(hy + 4, hx + 1, hx + 3).row(hy + 4, hx + 10, hx + 12);
    bangs.rect(hx, hy + 4, 2, 6).rect(hx + 12, hy + 4, 2, 6);
    pieces.push(fillP(bangs.clip(headMask(rig)), RAMPS.hairGreen));
    pieces.push(eyes(rig, DEFAULT_EYES));
    pieces.push(pxP([[hx + 7, hy + 8, BIRCH], ...mouth(hx + 6, hx + 7, hy + 10)]));
  } else {
    const hair = hairBack(rig, 7, 9)
      .add(hairTop(rig, 3))
      .add(new Mask().rect(hx, hy + 9, 6, 5));
    pieces.push(fillP(hair, RAMPS.hairGreen));
    pieces.push(eyes(rig, DEFAULT_EYES));
    pieces.push(
      pxP([
        [hx + 13, hy + 8, BIRCH],
        [hx + 12, hy + 10, VOID_BLACK],
      ]),
    );
  }
  return pieces;
}

const PLAGUE_EYES: EyeSpot = {
  front: { x: 3, y: 5, w: 2, h: 2 },
  side: { x: 10, y: 5, w: 2, h: 2 },
};

function plagueDoctor(rig: Rig): Piece[] {
  const { x: hx, y: hy } = rig.head;
  const pieces: Piece[] = [...legs(rig, RAMPS.leather, RAMPS.leather)];
  pieces.push(fillP(torsoMask(rig).add(skirtMask(rig, 27, 2)), RAMPS.black));
  pieces.push(...arms(rig, RAMPS.black, RAMPS.leather));
  pieces.push(fillP(headMask(rig), RAMPS.black));
  const lens = (b: Box): Px[] => [...rectPx(b, SKY_BLUE), [b.x, b.y, GLASS_LIGHT]];
  if (rig.view === 'down') {
    pieces.push(
      fillP(new Mask().box({ x: hx + 2, y: hy + 4, w: 10, h: 6 }, [1], [1]), RAMPS.leather),
    );
    pieces.push(pxP(eyeBoxes(rig, PLAGUE_EYES).flatMap(lens)));
    const beak = new Mask().rect(hx + 5, hy + 7, 4, 4).rect(hx + 6, hy + 11, 2, 2);
    pieces.push(fillP(beak, RAMPS.bone));
  } else if (rig.view === 'right') {
    pieces.push(
      fillP(new Mask().box({ x: hx + 8, y: hy + 4, w: 6, h: 6 }, [1], [1]), RAMPS.leather),
    );
    pieces.push(pxP(eyeBoxes(rig, PLAGUE_EYES).flatMap(lens)));
    const beak = new Mask()
      .row(hy + 7, hx + 12, hx + 16)
      .row(hy + 8, hx + 12, hx + 17)
      .row(hy + 9, hx + 12, hx + 18)
      .row(hy + 10, hx + 17, hx + 18);
    pieces.push(fillP(beak, RAMPS.bone));
  } else {
    pieces.push(pxP(mouth(hx + 2, hx + 11, hy + 6, CHARCOAL)));
  }
  return pieces;
}

function porcelainDoll(rig: Rig): Piece[] {
  const { x: hx, y: hy } = rig.head;
  const t = rig.torso;
  const pieces: Piece[] = [...legs(rig, RAMPS.porcelain, RAMPS.shoe)];
  pieces.push(fillP(torsoMask(rig).add(skirtMask(rig, 26, 2)), RAMPS.pink));
  if (rig.view === 'down') pieces.push(pxP(mouth(13, 18, t.y, BONE_WHITE)));
  // puffed sleeves
  const puffs = Mask.of(
    ...rig.arms.map((a) => boxMask({ x: a.x - (a.w > 2 ? 0 : 0), y: a.y, w: a.w, h: 3 })),
  );
  pieces.push(...arms(rig, RAMPS.porcelain, RAMPS.porcelain));
  pieces.push(fillP(puffs, RAMPS.pink));
  // ringlets hang beside the face
  if (rig.view !== 'right') {
    const curls = new Mask()
      .ellipse(hx + 0.5, hy + 7, 2, 3)
      .ellipse(hx + 0.5, hy + 11.5, 2, 2.5)
      .ellipse(hx + 13.5, hy + 7, 2, 3)
      .ellipse(hx + 13.5, hy + 11.5, 2, 2.5);
    pieces.push(fillP(curls, RAMPS.hairAuburn));
  } else {
    pieces.push(fillP(new Mask().ellipse(hx + 2.5, hy + 9, 2.5, 4.5), RAMPS.hairAuburn));
  }
  pieces.push(fillP(headMask(rig), RAMPS.porcelain));
  if (rig.view === 'up') {
    pieces.push(fillP(hairTop(rig, 11), RAMPS.hairAuburn));
    return pieces;
  }
  if (rig.view === 'down') {
    const hair = hairTop(rig, 4);
    hair.row(hy + 4, hx + 1, hx + 3).row(hy + 4, hx + 10, hx + 12);
    pieces.push(fillP(hair.clip(headMask(rig)), RAMPS.hairAuburn));
    pieces.push(eyes(rig, DEFAULT_EYES));
    pieces.push(
      pxP([
        ...mouth(hx + 2, hx + 3, hy + 9, CANDY_PINK),
        ...mouth(hx + 10, hx + 11, hy + 9, CANDY_PINK),
        ...mouth(hx + 6, hx + 7, hy + 10, WAX_RED),
        // a hairline crack
        [hx + 11, hy + 4, VOID_BLACK],
        [hx + 12, hy + 5, VOID_BLACK],
        [hx + 12, hy + 6, VOID_BLACK],
      ]),
    );
  } else {
    pieces.push(fillP(hairBack(rig, 6, 8).add(hairTop(rig, 3)), RAMPS.hairAuburn));
    pieces.push(eyes(rig, DEFAULT_EYES));
    pieces.push(pxP([...mouth(hx + 10, hx + 11, hy + 9, CANDY_PINK), [hx + 12, hy + 10, WAX_RED]]));
  }
  return pieces;
}

function headlessGentleman(rig: Rig): Piece[] {
  const { y: hy } = rig.head;
  const t = rig.torso;
  const pieces: Piece[] = [...legs(rig, RAMPS.iron, RAMPS.leather)];
  pieces.push(fillP(torsoMask(rig), RAMPS.coat));
  if (rig.view === 'down') {
    pieces.push(
      pxP([
        [15, t.y + 3, GILT_GOLD],
        [16, t.y + 3, GILT_GOLD],
        [15, t.y + 5, GILT_GOLD],
        [16, t.y + 5, GILT_GOLD],
      ]),
    );
  } else if (rig.view === 'right') {
    pieces.push(
      pxP([
        [t.x + t.w - 2, t.y + 3, GILT_GOLD],
        [t.x + t.w - 2, t.y + 5, GILT_GOLD],
      ]),
    );
  }
  pieces.push(...arms(rig, RAMPS.coat, RAMPS.bone));
  // a high white collar with an empty neck
  const collar = new Mask().box({ x: 12, y: t.y - 2, w: 8, h: 3 }, [1]);
  if (rig.view === 'right')
    collar.rect(12, t.y - 2, 8, 3, false).box({ x: 13, y: t.y - 2, w: 6, h: 3 }, [1]);
  pieces.push(fillP(collar, RAMPS.bone));
  if (rig.view !== 'up') {
    const x0 = rig.view === 'right' ? 15 : 14;
    pieces.push(pxP(mouth(x0, x0 + (rig.view === 'right' ? 1 : 3), t.y - 2, VOID_BLACK)));
  }
  // a ghostly wisp where the head would be
  const wisp = new Mask()
    .ellipse(16, hy + 9, 4, 3.5)
    .rect(14, hy + 4, 2, 2)
    .rect(17, hy + 3, 1, 3)
    .rect(15, hy + 2, 1, 2);
  pieces.push(fillP(wisp, RAMPS.wisp, { alpha: 144, outline: false }));
  return pieces;
}

export const BODIES: readonly BodySpec[] = [
  { id: 'bedsheet', name: 'Bedsheet Ghost', floating: true, eyes: DEFAULT_EYES, build: bedsheet },
  { id: 'skeleton', name: 'Skeleton', floating: false, eyes: SKULL_EYES, build: skeleton },
  { id: 'zombie', name: 'Zombie', floating: false, eyes: DEFAULT_EYES, build: zombie },
  { id: 'vampire', name: 'Vampire', floating: false, eyes: DEFAULT_EYES, build: vampire },
  { id: 'witch', name: 'Witch', floating: false, eyes: DEFAULT_EYES, build: witch },
  {
    id: 'plagueDoctor',
    name: 'Plague Doctor',
    floating: false,
    eyes: PLAGUE_EYES,
    build: plagueDoctor,
  },
  {
    id: 'porcelainDoll',
    name: 'Cursed Porcelain Doll',
    floating: false,
    eyes: DEFAULT_EYES,
    build: porcelainDoll,
  },
  {
    id: 'headlessGentleman',
    name: 'Headless Gentleman',
    floating: false,
    eyes: DEFAULT_EYES,
    build: headlessGentleman,
  },
];

export const shadowFor = (body: BodySpec): ShadowShape =>
  body.floating ? FLOAT_SHADOW : FOOT_SHADOW;
