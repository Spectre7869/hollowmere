/**
 * Plain Whiteboard drawing data and geometry, with no Yjs or DOM dependency. Every
 * replica draws in the same fixed board space (`BOARD_WIDTH` × `BOARD_HEIGHT`), so a
 * stroke lands in the same place on every screen whatever the canvas's CSS size.
 */

export const BOARD_WIDTH = 960;
export const BOARD_HEIGHT = 540;

/** Pen colors: palette ids that read well on the `bone-white` board. */
export const PEN_COLORS = [
  { id: 'void-black', label: 'Black' },
  { id: 'wax-red', label: 'Red' },
  { id: 'dusk-blue', label: 'Blue' },
  { id: 'leaf', label: 'Green' },
] as const;
export type PenColor = (typeof PEN_COLORS)[number]['id'];
const PEN_COLOR_IDS: ReadonlySet<string> = new Set(PEN_COLORS.map((c) => c.id));

export const STROKE_WIDTH = 4;
/** Distance within which the eraser removes a stroke, in board pixels. */
export const ERASER_RADIUS = 12;
/** Most points one stroke keeps; later points are dropped (keeps an update well under 64 KB). */
export const MAX_STROKE_POINTS = 2000;
/** Points closer than this to the previous kept point are skipped. */
export const MIN_POINT_DISTANCE = 2;
/** Canvas font size of text items, in board pixels. */
export const TEXT_FONT_PX = 20;
export const TEXT_LINE_PX = 24;
/** Width at which text items wrap, in board pixels. */
export const TEXT_WRAP_PX = 360;

export interface Stroke {
  id: string;
  color: PenColor;
  width: number;
  /** Flat `[x0, y0, x1, y1, …]` in integer board pixels. */
  points: number[];
}

export interface TextItem {
  id: string;
  x: number;
  y: number;
  color: PenColor;
  text: string;
}

export interface BoardSnapshot {
  strokes: Stroke[];
  texts: TextItem[];
}

export function isPenColor(value: unknown): value is PenColor {
  return typeof value === 'string' && PEN_COLOR_IDS.has(value);
}

/** Clamps a pointer position into integer board pixels. */
export function toBoardPoint(x: number, y: number): [number, number] {
  const cx = Math.min(BOARD_WIDTH, Math.max(0, Math.round(x)));
  const cy = Math.min(BOARD_HEIGHT, Math.max(0, Math.round(y)));
  return [cx, cy];
}

/**
 * Appends a pointer position to a stroke's flat point list, skipping points within
 * `MIN_POINT_DISTANCE` of the last one and stopping at `MAX_STROKE_POINTS`. Returns the
 * same array when nothing was added.
 */
export function appendPoint(points: readonly number[], x: number, y: number): number[] {
  const [px, py] = toBoardPoint(x, y);
  const n = points.length;
  if (n / 2 >= MAX_STROKE_POINTS) return points as number[];
  if (n >= 2) {
    const dx = px - points[n - 2]!;
    const dy = py - points[n - 1]!;
    if (dx * dx + dy * dy < MIN_POINT_DISTANCE * MIN_POINT_DISTANCE) return points as number[];
  }
  return [...points, px, py];
}

/** Squared distance from (x, y) to the segment (ax, ay)–(bx, by). */
function segmentDistanceSq(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
  const qx = ax + t * dx - x;
  const qy = ay + t * dy - y;
  return qx * qx + qy * qy;
}

/** True when an eraser at (x, y) with `radius` touches the stroke's line. */
export function strokeHit(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const reach = radius + stroke.width / 2;
  const reachSq = reach * reach;
  const p = stroke.points;
  if (p.length < 2) return false;
  if (p.length < 4) return segmentDistanceSq(x, y, p[0]!, p[1]!, p[0]!, p[1]!) <= reachSq;
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (segmentDistanceSq(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!) <= reachSq) return true;
  }
  return false;
}

/**
 * Reads a stroke from replicated data, or null when it is malformed. Remote data is
 * untrusted: only finite numbers and a known pen color are drawn.
 */
export function readStroke(raw: {
  id: unknown;
  color: unknown;
  width: unknown;
  points: unknown;
}): Stroke | null {
  if (typeof raw.id !== 'string' || !isPenColor(raw.color)) return null;
  if (typeof raw.width !== 'number' || !Number.isFinite(raw.width)) return null;
  if (!Array.isArray(raw.points)) return null;
  const points = raw.points.slice(0, MAX_STROKE_POINTS * 2);
  if (
    points.length % 2 !== 0 ||
    !points.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    return null;
  }
  const width = Math.min(16, Math.max(1, raw.width));
  return { id: raw.id, color: raw.color, width, points: points as number[] };
}

/** Reads a text item from replicated data, or null when it is malformed. */
export function readTextItem(raw: {
  id: unknown;
  x: unknown;
  y: unknown;
  color: unknown;
  text: unknown;
}): TextItem | null {
  if (typeof raw.id !== 'string' || !isPenColor(raw.color) || typeof raw.text !== 'string') {
    return null;
  }
  if (typeof raw.x !== 'number' || typeof raw.y !== 'number') return null;
  if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
  const [x, y] = toBoardPoint(raw.x, raw.y);
  return { id: raw.id, x, y, color: raw.color, text: raw.text };
}

/**
 * Greedy word wrap for a text item: splits on spaces and breaks over-long words, using
 * `measure` for the drawn width of a string.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const candidate = line === '' ? word : `${line} ${word}`;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line !== '') lines.push(line);
      // Break a word that alone is wider than the line.
      let rest = word;
      while (measure(rest) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}
