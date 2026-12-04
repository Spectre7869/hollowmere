/**
 * Layered Avatar parts (Req 3.2, 29.7): 6 outfits, 6 headwear, and 6
 * accessories. Each part is built from the rig of the Body_Type it is drawn
 * for, so every part frame shares the body frame origin pixel for pixel.
 *
 * Outfits are tintable. They are drawn in the neutral metal ramp
 * (`slate` detail, `steel` rim, `chrome` base) and the client swaps those three
 * colors for the chosen tint's ramp (see `TINTS`); details in other colors
 * (lining, shirt fronts, buckles) and the `void-black` outline keep their color.
 * Headwear and accessories are drawn in full color and are not tinted.
 *
 * A part's outline is drawn only where it extends past the body silhouette;
 * where it lies on the body, its own dark rim separates it. Small held objects
 * (`edge`) are outlined all round so they read over clothing.
 */
import {
  AUTUMN_GOLD,
  AUTUMN_RED,
  AUTUMN_RUST,
  BIRCH,
  BIRCH_DARK,
  BIRCH_LIGHT,
  BLOOD_RED,
  BONE,
  BONE_WHITE,
  BRUISED_PURPLE,
  BRUISED_PURPLE_DEEP,
  CANDY_PINK,
  CHARCOAL,
  CHROME,
  DARK_WOOD,
  DUSK_BLUE,
  GILT_GOLD,
  HEATHER_PURPLE,
  LEAF,
  LEAF_BRIGHT,
  LEAF_DEEP,
  LICHEN_GREEN,
  MAGENTA,
  MIDNIGHT_BLUE,
  MIDNIGHT_DEEP,
  MOSS_GREEN,
  OAK_BROWN,
  PARCHMENT_SHADOW,
  PLUM,
  PLUM_DEEP,
  PUMPKIN,
  PUMPKIN_DEEP,
  PUMPKIN_LIGHT,
  ROT_WOOD_DARK,
  SLATE,
  STEEL,
  SWAMP_GREEN,
  TEAL_CARPET,
  TEAL_CARPET_DEEP,
  TEAL_CARPET_LIGHT,
  VOID_BLACK,
  WATER_BLUE,
  WAX_RED,
} from '@hollowmere/shared';
import type { PartKind } from '../asset-inventory';
import { eyeBoxes, type BodySpec } from './character-bodies';
import {
  Mask,
  boxMask,
  fillP,
  headMask,
  pxP,
  type Box,
  type Piece,
  type Px,
  type Ramp,
  type Rig,
} from './character-rig';

/** Neutral outfit ramp; the client replaces these three colors with a tint ramp. */
export const NEUTRAL: Ramp = { dark: STEEL, base: CHROME };
export const NEUTRAL_DETAIL = SLATE;
/** `[detail, rim, base]` order used by the tint swap. */
export const NEUTRAL_RAMP = [SLATE, STEEL, CHROME] as const;

export interface TintSpec {
  /** Palette id of the tint's base color. */
  id: string;
  name: string;
  hex: string;
  /** Replaces `NEUTRAL_RAMP` color for color: `[detail, rim, base]`, one palette family. */
  ramp: readonly [string, string, string];
}

export const TINTS: readonly TintSpec[] = [
  { id: 'chrome', name: 'Office Grey', hex: CHROME, ramp: NEUTRAL_RAMP },
  {
    id: 'heather-purple',
    name: 'Heather',
    hex: HEATHER_PURPLE,
    ramp: [BRUISED_PURPLE_DEEP, BRUISED_PURPLE, HEATHER_PURPLE],
  },
  {
    id: 'lichen-green',
    name: 'Lichen',
    hex: LICHEN_GREEN,
    ramp: [SWAMP_GREEN, MOSS_GREEN, LICHEN_GREEN],
  },
  {
    id: 'pumpkin-light',
    name: 'Pumpkin',
    hex: PUMPKIN_LIGHT,
    ramp: [PUMPKIN_DEEP, PUMPKIN, PUMPKIN_LIGHT],
  },
  {
    id: 'teal-carpet-light',
    name: 'Teal',
    hex: TEAL_CARPET_LIGHT,
    ramp: [TEAL_CARPET_DEEP, TEAL_CARPET, TEAL_CARPET_LIGHT],
  },
  { id: 'magenta', name: 'Plum', hex: MAGENTA, ramp: [PLUM_DEEP, PLUM, MAGENTA] },
  {
    id: 'dusk-blue',
    name: 'Midnight',
    hex: DUSK_BLUE,
    ramp: [MIDNIGHT_DEEP, MIDNIGHT_BLUE, DUSK_BLUE],
  },
  { id: 'birch-light', name: 'Khaki', hex: BIRCH_LIGHT, ramp: [BIRCH_DARK, BIRCH, BIRCH_LIGHT] },
];

export interface PartSpec {
  id: string;
  name: string;
  kind: PartKind;
  tintable: boolean;
  build(rig: Rig, body: BodySpec): Piece[];
}

const rectPx = (b: Box, hex: string): Px[] => {
  const out: Px[] = [];
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) out.push([x, y, hex]);
  return out;
};
const rowPx = (y: number, x0: number, x1: number, hex: string): Px[] =>
  rectPx({ x: x0, y, w: x1 - x0 + 1, h: 1 }, hex);
const colPx = (x: number, y0: number, y1: number, hex: string): Px[] =>
  rectPx({ x, y: y0, w: 1, h: y1 - y0 + 1 }, hex);

// ---- outfits ----

const torsoMask = (rig: Rig): Mask => boxMask(rig.torso, [1]);
const sleevesMask = (rig: Rig): Mask => Mask.of(...rig.arms.map((a) => boxMask(a)));

/** Shirt body and sleeves; in the side view the near sleeve is drawn over the torso. */
function shirt(rig: Rig, ramp: Ramp = NEUTRAL): Piece[] {
  return [fillP(torsoMask(rig), ramp), fillP(sleevesMask(rig), ramp)];
}

const buttonShirt = (rig: Rig): Piece[] => {
  const t = rig.torso;
  const out = shirt(rig);
  if (rig.view === 'down') {
    out.push(
      pxP([
        [13, t.y, STEEL],
        [14, t.y + 1, STEEL],
        [17, t.y + 1, STEEL],
        [18, t.y, STEEL],
        ...rowPx(t.y, 15, 16, NEUTRAL_DETAIL),
        ...colPx(15, t.y + 1, t.y + 4, NEUTRAL_DETAIL),
        ...colPx(16, t.y + 1, t.y + 5, NEUTRAL_DETAIL),
      ]),
    );
  } else if (rig.view === 'up') {
    out.push(pxP(rowPx(t.y, 13, 18, STEEL)));
  } else {
    out.push(pxP([[17, t.y, STEEL], ...colPx(18, t.y + 1, t.y + 4, NEUTRAL_DETAIL)]));
  }
  return out;
};

const hoodie = (rig: Rig): Piece[] => {
  const t = rig.torso;
  const out = shirt(rig);
  if (rig.view === 'down') {
    out.push(
      pxP([
        ...rowPx(t.y, 12, 19, STEEL),
        ...colPx(14, t.y + 1, t.y + 3, NEUTRAL_DETAIL),
        ...colPx(17, t.y + 1, t.y + 3, NEUTRAL_DETAIL),
        ...rowPx(t.y + 5, 12, 19, STEEL),
        [12, t.y + 6, STEEL],
        [19, t.y + 6, STEEL],
      ]),
    );
  } else if (rig.view === 'up') {
    out.push(fillP(new Mask().box({ x: 11, y: t.y - 1, w: 10, h: 5 }, [2], [1]), NEUTRAL));
  } else {
    out.push(fillP(new Mask().box({ x: 10, y: t.y - 1, w: 4, h: 4 }, [1]), NEUTRAL));
    out.push(pxP(colPx(18, t.y + 1, t.y + 3, NEUTRAL_DETAIL)));
  }
  // ribbed cuffs and hem
  out.push(pxP(rowPx(t.y + t.h - 1, t.x + 1, t.x + t.w - 2, STEEL)));
  return out;
};

const batSweater = (rig: Rig): Piece[] => {
  const t = rig.torso;
  const out = shirt(rig);
  const cuffs: Px[] = [];
  for (const a of rig.arms) cuffs.push(...rowPx(a.y + a.h - 1, a.x, a.x + a.w - 1, NEUTRAL_DETAIL));
  out.push(pxP([...cuffs, ...rowPx(t.y + t.h - 1, t.x + 1, t.x + t.w - 2, NEUTRAL_DETAIL)]));
  if (rig.view === 'down') {
    const y = t.y + 2;
    out.push(
      pxP([
        [12, y, NEUTRAL_DETAIL],
        [15, y, NEUTRAL_DETAIL],
        [16, y, NEUTRAL_DETAIL],
        [19, y, NEUTRAL_DETAIL],
        ...rowPx(y + 1, 12, 19, NEUTRAL_DETAIL),
        [13, y + 2, NEUTRAL_DETAIL],
        [15, y + 2, NEUTRAL_DETAIL],
        [16, y + 2, NEUTRAL_DETAIL],
        [18, y + 2, NEUTRAL_DETAIL],
      ]),
    );
  }
  return out;
};

const blazer = (rig: Rig): Piece[] => {
  const t = rig.torso;
  const out = shirt(rig);
  if (rig.view === 'down') {
    out.push(
      pxP([
        ...rowPx(t.y, 14, 17, BONE_WHITE),
        ...rowPx(t.y + 1, 14, 17, BONE_WHITE),
        ...rowPx(t.y + 2, 15, 16, BONE_WHITE),
        [13, t.y, STEEL],
        [13, t.y + 1, STEEL],
        [14, t.y + 2, STEEL],
        [18, t.y, STEEL],
        [18, t.y + 1, STEEL],
        [17, t.y + 2, STEEL],
        [15, t.y + 3, STEEL],
        [16, t.y + 4, NEUTRAL_DETAIL],
        [16, t.y + 6, NEUTRAL_DETAIL],
        [19, t.y + 2, CANDY_PINK],
      ]),
    );
  } else if (rig.view === 'right') {
    out.push(
      pxP([
        ...colPx(18, t.y, t.y + 1, BONE_WHITE),
        [17, t.y + 2, STEEL],
        [18, t.y + 4, NEUTRAL_DETAIL],
      ]),
    );
  } else {
    out.push(pxP(colPx(15, t.y + 4, t.y + 7, STEEL)));
  }
  return out;
};

const LINING: Ramp = { dark: BLOOD_RED, base: WAX_RED };

const cape = (rig: Rig): Piece[] => {
  const t = rig.torso;
  const hem = 26;
  if (rig.view === 'up') {
    const back = new Mask();
    for (let y = t.y; y <= hem; y++) {
      const g = Math.min(3, y - t.y + 1);
      back.row(y, 10 - g, 21 + g);
    }
    for (let x = 7; x <= 24; x++) if ((x & 3) === 1) back.set(x, hem, false);
    const collar = new Mask().box({ x: 9, y: t.y - 3, w: 14, h: 3 }, [1]);
    return [fillP(back, NEUTRAL), fillP(collar, NEUTRAL), pxP(colPx(15, t.y + 2, hem - 1, STEEL))];
  }
  if (rig.view === 'right') {
    const back = new Mask();
    for (let y = t.y; y <= hem; y++) back.row(y, y >= t.y + 4 ? 8 : 9, 11);
    const collar = new Mask().box({ x: 9, y: t.y - 3, w: 4, h: 4 }, [1]);
    return [fillP(back, NEUTRAL), fillP(collar, LINING), pxP([[12, t.y, GILT_GOLD]])];
  }
  const sides = new Mask();
  for (let y = t.y + 1; y <= hem; y++) sides.row(y, 6, 7).row(y, 24, 25);
  sides.row(t.y, 7, 9).row(t.y, 22, 24);
  const collar = new Mask()
    .set(7, t.y - 3)
    .row(t.y - 2, 7, 8)
    .row(t.y - 1, 7, 9)
    .set(24, t.y - 3)
    .row(t.y - 2, 23, 24)
    .row(t.y - 1, 22, 24);
  return [
    fillP(sides, NEUTRAL),
    fillP(collar, LINING),
    pxP([...rowPx(t.y, 11, 20, NEUTRAL_DETAIL), [11, t.y, GILT_GOLD], [20, t.y, GILT_GOLD]]),
  ];
};

const robe = (rig: Rig): Piece[] => {
  const t = rig.torso;
  const body = torsoMask(rig);
  const top = t.y + t.h;
  for (let y = top; y <= 27; y++) {
    const g = y >= 26 ? 2 : 1;
    body.row(y, t.x - g, t.x + t.w - 1 + g);
  }
  const sleeves = sleevesMask(rig);
  for (const a of rig.arms) sleeves.row(a.y + a.h - 1, a.x - 1, a.x + a.w);
  const out: Piece[] = [fillP(body, NEUTRAL), fillP(sleeves, NEUTRAL)];
  const belt = rowPx(t.y + 5, t.x + 1, t.x + t.w - 2, NEUTRAL_DETAIL);
  if (rig.view === 'down') {
    out.push(
      pxP([
        ...belt,
        [15, t.y + 5, GILT_GOLD],
        [16, t.y + 5, GILT_GOLD],
        ...colPx(15, t.y + 6, 26, STEEL),
      ]),
    );
  } else {
    out.push(pxP(belt));
  }
  return out;
};

// ---- headwear ----

const WITCH_HAT: Ramp = { dark: BRUISED_PURPLE_DEEP, base: BRUISED_PURPLE, light: HEATHER_PURPLE };
const PUMPKIN_KNIT: Ramp = { dark: PUMPKIN_DEEP, base: PUMPKIN, light: PUMPKIN_LIGHT };
const DARK_METAL: Ramp = { dark: CHARCOAL, base: SLATE, light: STEEL };
const HORN: Ramp = { dark: AUTUMN_RUST, base: AUTUMN_RED, light: AUTUMN_GOLD };
const CUSHION: Ramp = { dark: PLUM_DEEP, base: PLUM, light: MAGENTA };
const MUG: Ramp = { dark: PARCHMENT_SHADOW, base: BONE, light: BONE_WHITE };
const CASE: Ramp = { dark: ROT_WOOD_DARK, base: DARK_WOOD, light: OAK_BROWN };
const SCARF: Ramp = { dark: TEAL_CARPET_DEEP, base: TEAL_CARPET, light: TEAL_CARPET_LIGHT };
const BADGE: Ramp = { dark: PARCHMENT_SHADOW, base: BONE_WHITE };

const witchHat = (rig: Rig): Piece[] => {
  const hy = rig.head.y;
  const tip = rig.view === 'right' ? -1 : 1;
  const cone = new Mask()
    .row(hy - 4, 15 + tip * 2, 16 + tip * 2)
    .row(hy - 3, 14 + tip, 17 + tip)
    .row(hy - 2, 13, 18)
    .row(hy - 1, 12, 19)
    .row(hy, 11, 20)
    .row(hy + 1, 11, 20);
  const brim = new Mask().row(hy + 2, 7, 24).row(hy + 3, 8, 23);
  return [
    fillP(cone, WITCH_HAT),
    fillP(brim, WITCH_HAT),
    pxP([...rowPx(hy + 1, 11, 20, GILT_GOLD), [15, hy + 1, DARK_WOOD], [16, hy + 1, DARK_WOOD]]),
  ];
};

const pumpkinBeanie = (rig: Rig): Piece[] => {
  const hy = rig.head.y;
  const dome = new Mask().ellipse(16, hy + 4, 7.5, 5.5).rows(hy - 1, hy + 2);
  const cuff = new Mask().box({ x: 9, y: hy + 3, w: 14, h: 2 }, [0]);
  const stem = new Mask().rect(15, hy - 3, 2, 2);
  const ribs: Px[] =
    rig.view === 'right'
      ? [...colPx(13, hy, hy + 2, PUMPKIN_DEEP), ...colPx(18, hy, hy + 2, PUMPKIN_DEEP)]
      : [...colPx(12, hy, hy + 2, PUMPKIN_DEEP), ...colPx(19, hy, hy + 2, PUMPKIN_DEEP)];
  return [
    fillP(dome, PUMPKIN_KNIT),
    fillP(cuff, { dark: PUMPKIN_DEEP, base: PUMPKIN }),
    fillP(stem, { dark: LEAF_DEEP, base: LEAF }),
    pxP([...ribs, [17, hy - 2, LEAF_BRIGHT], [18, hy - 2, LEAF_BRIGHT]]),
  ];
};

const catEars = (rig: Rig): Piece[] => {
  const hy = rig.head.y;
  const ear = (x0: number, dir: 1 | -1): Mask => {
    const m = new Mask();
    for (let i = 0; i < 4; i++) m.row(hy - 3 + i, x0, x0 + dir * i);
    return m;
  };
  const side = rig.view === 'right';
  const ears = side ? Mask.of(ear(11, 1), ear(17, 1)) : Mask.of(ear(10, 1), ear(21, -1));
  const band = new Mask().row(hy + 1, 10, 21);
  const inner: Px[] =
    rig.view === 'down'
      ? [
          [11, hy - 1, CANDY_PINK],
          [11, hy, CANDY_PINK],
          [12, hy, CANDY_PINK],
          [20, hy - 1, CANDY_PINK],
          [20, hy, CANDY_PINK],
          [19, hy, CANDY_PINK],
        ]
      : side
        ? [
            [18, hy - 1, CANDY_PINK],
            [18, hy, CANDY_PINK],
          ]
        : [];
  return [
    fillP(ears, DARK_METAL),
    fillP(band, { dark: CHARCOAL, base: SLATE }, { shade: 'flat' }),
    pxP(inner),
  ];
};

const topHat = (rig: Rig): Piece[] => {
  const hy = rig.head.y;
  const crown = new Mask().rect(11, hy - 4, 10, 6);
  const brim = new Mask().row(hy + 2, 8, 23).row(hy + 1, 9, 22);
  return [
    fillP(crown, DARK_METAL),
    fillP(brim, DARK_METAL),
    pxP([...rowPx(hy, 11, 19, WAX_RED), [20, hy, BLOOD_RED]]),
  ];
};

const devilHorns = (rig: Rig): Piece[] => {
  const hy = rig.head.y;
  const left = new Mask()
    .set(10, hy - 3)
    .row(hy - 2, 10, 11)
    .row(hy - 1, 11, 12)
    .row(hy, 11, 13)
    .row(hy + 1, 12, 13);
  const pair =
    rig.view === 'right' ? Mask.of(left.clone(), shiftX(left, 5)) : Mask.of(left, left.mirror());
  return [fillP(pair, HORN)];
};

function shiftX(m: Mask, dx: number): Mask {
  const out = new Mask();
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (m.has(x, y)) out.set(x + dx, y);
  return out;
}

const headphones = (rig: Rig): Piece[] => {
  const hy = rig.head.y;
  const head = headMask(rig);
  const grown = new Mask();
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++)
      if (head.has(x, y) || head.has(x - 1, y) || head.has(x + 1, y) || head.has(x, y - 1))
        grown.set(x, y);
  const band = grown.sub(head).rows(hy - 1, hy + 4);
  if (rig.view === 'right') {
    const cup = new Mask().box({ x: 13, y: hy + 5, w: 4, h: 5 }, [1], [1]);
    const strap = new Mask().rect(14, hy - 1, 2, 6).clip(Mask.of(head, band));
    return [
      fillP(band.rows(hy - 1, hy + 1), DARK_METAL),
      fillP(strap, DARK_METAL),
      fillP(cup, CUSHION),
    ];
  }
  const cups = new Mask()
    .box({ x: 7, y: hy + 5, w: 3, h: 5 }, [1], [1])
    .box({ x: 22, y: hy + 5, w: 3, h: 5 }, [1], [1]);
  return [fillP(band, DARK_METAL), fillP(cups, CUSHION)];
};

// ---- accessories ----

/** The hand an item is held in: the character's right hand. */
function holdingHand(rig: Rig): Box {
  if (rig.view === 'right') return rig.hands[0] as Box;
  return (rig.view === 'down' ? rig.hands[1] : rig.hands[0]) as Box;
}
/** The other hand (front and back views only). */
function otherHand(rig: Rig): Box {
  if (rig.view === 'right') return rig.hands[0] as Box;
  return (rig.view === 'down' ? rig.hands[0] : rig.hands[1]) as Box;
}
/** +1 when the held item sits to the right of the hand on screen. */
function outward(rig: Rig, hand: Box): 1 | -1 {
  if (rig.view === 'right') return 1;
  return hand.x > 15 ? 1 : -1;
}

const coffeeMug = (rig: Rig): Piece[] => {
  const h = holdingHand(rig);
  const dir = outward(rig, h);
  const x = rig.view === 'right' ? h.x + 2 : dir > 0 ? h.x + 1 : h.x - 3;
  const y = h.y - 2;
  const mug = new Mask().rect(x, y, 4, 4);
  const handle =
    dir > 0 ? new Mask().rect(x + 4, y + 1, 1, 2) : new Mask().rect(x - 1, y + 1, 1, 2);
  return [
    fillP(mug, MUG, { edge: true }),
    fillP(handle, MUG, { edge: true, shade: 'flat' }),
    pxP([...rowPx(y, x + 1, x + 2, DARK_WOOD), ...rowPx(y + 2, x, x + 3, PUMPKIN)]),
  ];
};

const briefcase = (rig: Rig): Piece[] => {
  const h = holdingHand(rig);
  const dir = outward(rig, h);
  const w = rig.view === 'right' ? 3 : 5;
  const x = rig.view === 'right' ? h.x : dir > 0 ? h.x - 1 : h.x - 2;
  const y = h.y + 2;
  const body = new Mask().box({ x, y, w, h: 4 }, [], [0]);
  const handle = new Mask().row(h.y + 1, x + 1, x + w - 2);
  return [
    fillP(handle, { dark: CHARCOAL, base: CHARCOAL }, { edge: true }),
    fillP(body, CASE, { edge: true }),
    pxP([[x + Math.floor(w / 2), y + 1, GILT_GOLD]]),
  ];
};

const lanyard = (rig: Rig): Piece[] => {
  const t = rig.torso;
  if (rig.view === 'up') return [pxP(rowPx(t.y, 13, 18, WATER_BLUE))];
  if (rig.view === 'right') {
    const badge = new Mask().rect(17, t.y + 3, 2, 3);
    return [
      pxP([
        [15, t.y, WATER_BLUE],
        [16, t.y + 1, WATER_BLUE],
        [17, t.y + 2, WATER_BLUE],
      ]),
      fillP(badge, BADGE, { edge: true }),
    ];
  }
  const badge = new Mask().rect(14, t.y + 3, 4, 3);
  return [
    pxP([
      [13, t.y, WATER_BLUE],
      [13, t.y + 1, WATER_BLUE],
      [14, t.y + 2, WATER_BLUE],
      [18, t.y, WATER_BLUE],
      [18, t.y + 1, WATER_BLUE],
      [17, t.y + 2, WATER_BLUE],
    ]),
    fillP(badge, BADGE, { edge: true }),
    pxP([...rowPx(t.y + 3, 14, 17, WATER_BLUE), [15, t.y + 4, SLATE]]),
  ];
};

const candyBucket = (rig: Rig): Piece[] => {
  const h = rig.view === 'right' ? holdingHand(rig) : otherHand(rig);
  const dir = outward(rig, h);
  const x = rig.view === 'right' ? h.x + 1 : dir > 0 ? h.x + 1 : h.x - 5;
  const y = h.y + 1;
  const bucket = new Mask().box({ x, y, w: 6, h: 5 }, [0], [1]);
  const handle: Px[] = [
    [x, y - 1, CHARCOAL],
    [x + 5, y - 1, CHARCOAL],
    ...rowPx(y - 2, x + 1, x + 4, CHARCOAL),
  ];
  const face: Px[] =
    rig.view === 'up'
      ? []
      : [
          [x + 1, y + 1, VOID_BLACK],
          [x + 4, y + 1, VOID_BLACK],
          ...rowPx(y + 3, x + 1, x + 4, VOID_BLACK),
          [x + 2, y + 3, PUMPKIN_DEEP],
        ];
  return [
    fillP(bucket, PUMPKIN_KNIT, { edge: true }),
    pxP([...handle, ...face, ...rowPx(y, x + 1, x + 4, PUMPKIN_DEEP)]),
  ];
};

const scarf = (rig: Rig): Piece[] => {
  const t = rig.torso;
  const wrap = new Mask().box({ x: 11, y: t.y - 1, w: 10, h: 3 }, [1]);
  if (rig.view === 'right') {
    const tail = new Mask().rect(9, t.y, 2, 4).set(8, t.y + 3);
    return [
      fillP(tail, SCARF),
      fillP(new Mask().box({ x: 11, y: t.y - 1, w: 9, h: 3 }, [1]), SCARF),
      pxP([
        [9, t.y + 2, BONE_WHITE],
        [10, t.y + 2, BONE_WHITE],
      ]),
    ];
  }
  const tx = rig.view === 'down' ? 18 : 12;
  const tail = new Mask().rect(tx, t.y + 2, 2, 4);
  return [
    fillP(wrap, SCARF),
    fillP(tail, SCARF),
    pxP([
      [tx, t.y + 3, BONE_WHITE],
      [tx + 1, t.y + 3, BONE_WHITE],
    ]),
  ];
};

const glasses = (rig: Rig, body: BodySpec): Piece[] => {
  const { x: hx, y: hy, w: hw } = rig.head;
  if (rig.view === 'up')
    return [
      pxP([
        [hx, hy + 6, CHARCOAL],
        [hx + hw - 1, hy + 6, CHARCOAL],
      ]),
    ];
  const pts: Px[] = [];
  const rings = eyeBoxes(rig, body.eyes).map((e) => ({
    x: e.x - 1,
    y: e.y - 1,
    w: e.w + 2,
    h: e.h + 2,
  }));
  for (const r of rings) {
    pts.push(
      ...rowPx(r.y, r.x, r.x + r.w - 1, CHARCOAL),
      ...rowPx(r.y + r.h - 1, r.x, r.x + r.w - 1, CHARCOAL),
    );
    pts.push(
      ...colPx(r.x, r.y, r.y + r.h - 1, CHARCOAL),
      ...colPx(r.x + r.w - 1, r.y, r.y + r.h - 1, CHARCOAL),
    );
  }
  const [a, b] = rings;
  if (a && b) pts.push(...rowPx(a.y + 1, a.x + a.w, b.x - 1, CHARCOAL));
  else if (a) pts.push(...rowPx(a.y + 1, hx + 4, a.x - 1, CHARCOAL));
  return [pxP(pts)];
};

export const PARTS: readonly PartSpec[] = [
  {
    id: 'button-shirt',
    name: 'Button Shirt & Tie',
    kind: 'outfits',
    tintable: true,
    build: buttonShirt,
  },
  { id: 'hoodie', name: 'Hoodie', kind: 'outfits', tintable: true, build: hoodie },
  { id: 'bat-sweater', name: 'Bat Sweater', kind: 'outfits', tintable: true, build: batSweater },
  { id: 'blazer', name: 'Blazer', kind: 'outfits', tintable: true, build: blazer },
  { id: 'cape', name: 'Vampire Cape', kind: 'outfits', tintable: true, build: cape },
  { id: 'robe', name: 'Wizard Robe', kind: 'outfits', tintable: true, build: robe },
  { id: 'witch-hat', name: 'Witch Hat', kind: 'headwear', tintable: false, build: witchHat },
  {
    id: 'pumpkin-beanie',
    name: 'Pumpkin Beanie',
    kind: 'headwear',
    tintable: false,
    build: pumpkinBeanie,
  },
  { id: 'cat-ears', name: 'Cat Ears', kind: 'headwear', tintable: false, build: catEars },
  { id: 'top-hat', name: 'Top Hat', kind: 'headwear', tintable: false, build: topHat },
  { id: 'devil-horns', name: 'Devil Horns', kind: 'headwear', tintable: false, build: devilHorns },
  { id: 'headphones', name: 'Headphones', kind: 'headwear', tintable: false, build: headphones },
  { id: 'coffee-mug', name: 'Coffee Mug', kind: 'accessories', tintable: false, build: coffeeMug },
  { id: 'briefcase', name: 'Briefcase', kind: 'accessories', tintable: false, build: briefcase },
  { id: 'lanyard', name: 'ID Lanyard', kind: 'accessories', tintable: false, build: lanyard },
  {
    id: 'candy-bucket',
    name: 'Candy Bucket',
    kind: 'accessories',
    tintable: false,
    build: candyBucket,
  },
  { id: 'scarf', name: 'Knit Scarf', kind: 'accessories', tintable: false, build: scarf },
  { id: 'glasses', name: 'Round Glasses', kind: 'accessories', tintable: false, build: glasses },
];
