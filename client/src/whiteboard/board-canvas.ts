/**
 * Draws a Whiteboard snapshot on a 2D canvas in board space: the `bone-white` surface,
 * then strokes as round-capped polylines, then text items wrapped at `TEXT_WRAP_PX`.
 * The `chrome` frame is the canvas's CSS border.
 */
import { HOLLOWMERE_PALETTE } from '@hollowmere/shared';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  TEXT_FONT_PX,
  TEXT_LINE_PX,
  TEXT_WRAP_PX,
  wrapText,
  type BoardSnapshot,
  type PenColor,
} from './whiteboard-model';

const HEX: ReadonlyMap<string, string> = new Map(HOLLOWMERE_PALETTE.map((e) => [e.id, e.hex]));

export function paletteHex(id: string): string {
  return HEX.get(id) ?? HEX.get('void-black') ?? 'black';
}

/** The parts of `CanvasRenderingContext2D` the board uses. */
export type BoardContext = Pick<
  CanvasRenderingContext2D,
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'stroke'
  | 'fill'
  | 'fillRect'
  | 'fillText'
  | 'measureText'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'font'
  | 'textBaseline'
>;

export interface DraftStroke {
  color: PenColor;
  width: number;
  points: readonly number[];
}

export function drawPolyline(
  ctx: BoardContext,
  color: string,
  width: number,
  p: readonly number[],
) {
  if (p.length < 2) return;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (p.length < 4) {
    // A single tap draws a dot.
    ctx.arc(p[0]!, p[1]!, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(p[0]!, p[1]!);
  for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
  ctx.stroke();
}

export function drawBoard(ctx: BoardContext, snapshot: BoardSnapshot, draft: DraftStroke | null) {
  ctx.fillStyle = paletteHex('bone-white');
  ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
  for (const s of snapshot.strokes) drawPolyline(ctx, paletteHex(s.color), s.width, s.points);
  if (draft !== null) drawPolyline(ctx, paletteHex(draft.color), draft.width, draft.points);
  ctx.font = `${TEXT_FONT_PX}px 'Hollowmere Body', Georgia, 'Times New Roman', serif`;
  ctx.textBaseline = 'top';
  const measure = (s: string): number => ctx.measureText(s).width;
  for (const t of snapshot.texts) {
    ctx.fillStyle = paletteHex(t.color);
    const lines = wrapText(t.text, TEXT_WRAP_PX, measure);
    lines.forEach((line, i) => ctx.fillText(line, t.x, t.y + i * TEXT_LINE_PX));
  }
}
