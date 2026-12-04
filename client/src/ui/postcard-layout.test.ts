import { HOLLOWMERE_PALETTE } from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import {
  canSharePostcard,
  drawPostcard,
  POSTCARD_BAND,
  POSTCARD_CAPTION,
  POSTCARD_COLORS,
  POSTCARD_FILE_NAME,
  POSTCARD_FRAME,
  POSTCARD_INNER_LINE,
  postcardLayout,
  type PostcardContext,
} from './postcard-layout';

function recorder() {
  const calls: unknown[][] = [];
  const ctx: PostcardContext = {
    fillStyle: '',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    fillRect: (...a) => void calls.push(['fillRect', ctx.fillStyle, ...a]),
    drawImage: (_img, ...a) => void calls.push(['drawImage', ...a]),
    fillText: (text, x, y) => void calls.push(['fillText', text, ctx.fillStyle, ctx.font, x, y]),
  };
  return { ctx, calls };
}

describe('postcard layout (Req 59.5)', () => {
  it('frames the picture with gilt and a dark-wood line, and adds the caption band', () => {
    const l = postcardLayout(800, 600);
    const inset = POSTCARD_FRAME + POSTCARD_INNER_LINE;
    expect(l.picture).toEqual({ x: inset, y: inset, width: 800, height: 600 });
    expect(l.width).toBe(800 + inset * 2);
    expect(l.height).toBe(inset + 600 + POSTCARD_INNER_LINE + POSTCARD_BAND + POSTCARD_FRAME);
    expect(l.captionY).toBeLessThan(l.nameY);
    expect(l.nameY).toBeLessThan(l.height - POSTCARD_FRAME);
  });

  it('scales very wide snapshots down and survives a broken size', () => {
    expect(postcardLayout(3200, 1800).picture).toMatchObject({ width: 1600, height: 900 });
    expect(postcardLayout(Number.NaN, 0).picture).toMatchObject({ width: 1, height: 1 });
  });
});

describe('drawPostcard (Req 59.5)', () => {
  it('draws the gilded frame, the picture, the caption, and the name', () => {
    const { ctx, calls } = recorder();
    const layout = postcardLayout(400, 300);
    drawPostcard(ctx, {} as CanvasImageSource, layout, '  Ada  ');
    expect(calls[0]).toEqual([
      'fillRect',
      POSTCARD_COLORS.frame,
      0,
      0,
      layout.width,
      layout.height,
    ]);
    expect(calls).toContainEqual(['drawImage', layout.picture.x, layout.picture.y, 400, 300]);
    const texts = calls.filter((c) => c[0] === 'fillText');
    expect(texts.map((t) => t[1])).toEqual([POSTCARD_CAPTION, 'Ada']);
    expect(texts[0]![3]).toContain('Pirata One');
    expect(ctx.imageSmoothingEnabled).toBe(false);
    expect(POSTCARD_CAPTION).toBe('Hollowmere · Kiroween 2026');
    expect(POSTCARD_FILE_NAME).toBe('hollowmere-postcard.png');
  });

  it('leaves the name out when it is empty', () => {
    const { ctx, calls } = recorder();
    drawPostcard(ctx, {} as CanvasImageSource, postcardLayout(400, 300), ' ');
    expect(calls.filter((c) => c[0] === 'fillText')).toHaveLength(1);
  });

  it('uses only Hollowmere_Palette colors', () => {
    const hexes = new Set(HOLLOWMERE_PALETTE.map((e) => e.hex));
    for (const color of Object.values(POSTCARD_COLORS)) expect(hexes.has(color)).toBe(true);
  });
});

describe('canSharePostcard (Req 59.5)', () => {
  const file = {} as File;
  const sharing = { share: async () => undefined, canShare: () => true };

  it('offers Share only on touch-only devices that can share the file', () => {
    expect(canSharePostcard(sharing, true, file)).toBe(true);
    expect(canSharePostcard(sharing, false, file)).toBe(false);
    expect(canSharePostcard({ share: sharing.share }, true, file)).toBe(false);
    expect(canSharePostcard({ ...sharing, canShare: () => false }, true, file)).toBe(false);
    expect(canSharePostcard(undefined, true, file)).toBe(false);
    expect(canSharePostcard(sharing, true, null)).toBe(false);
    const throwing = {
      ...sharing,
      canShare: () => {
        throw new Error('no');
      },
    };
    expect(canSharePostcard(throwing, true, file)).toBe(false);
  });
});
