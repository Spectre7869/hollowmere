/**
 * Asset check script (Req 29.4, 29.11, 29.13). Run with `npm run assets:check`.
 *
 * Reads every PNG under `assets/` and reports:
 * - each off-palette color per file: the file name and the `#rrggbb` value of
 *   every non-transparent pixel color not in the Hollowmere_Palette. Fully
 *   transparent pixels are exempt; semi-transparent pixels must still use a
 *   palette RGB (Req 29.5, 29.11);
 * - each required asset from Req 29.6–29.9 that is missing (Req 29.13);
 * - each Tile or character frame that is not exactly 32×32 (Req 29.4, 29.13);
 * - each PNG that cannot be decoded.
 *
 * Exits non-zero if any issue is found. The check logic is pure and works on
 * in-memory file contents; only `readPngFiles` and `main` touch the disk.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPaletteColor } from '@hollowmere/shared';
import {
  BODY_TYPES,
  DIRECTIONS,
  FRAME_SIZE,
  IDLE_FRAMES_MAX,
  IDLE_FRAMES_MIN,
  MIN_PARTS_PER_KIND,
  PART_KINDS,
  PHASE1_SOUND_MAX_PEAK,
  REQUIRED_EFFECTS,
  REQUIRED_ICONS,
  REQUIRED_PHASE1_IMAGES,
  REQUIRED_PHASE1_SOUNDS,
  REQUIRED_SOUNDS,
  WALK_FRAMES,
  bodyDir,
  bodyFramePath,
  mustBeFrameSized,
  partDir,
  partFramePath,
  partKindDir,
  type BodyTypeId,
  type Direction,
} from './asset-inventory';
import { lockPathFor, waitForLockClear } from './asset-lock';
import type { PixelImage } from './png';
import { decodePng } from './png-decode';
import { WAV_HEADER_BYTES } from './wav';

export type AssetIssueKind = 'palette' | 'missing' | 'size' | 'count' | 'unreadable';

export interface AssetIssue {
  kind: AssetIssueKind;
  /** Path relative to `assets/`, `/`-separated. Directories end with `/`. */
  file: string;
  message: string;
  /** Off-palette color as `#rrggbb`, for `palette` issues. */
  color?: string;
}

/** Pixel size of each PNG; `null` when the file could not be decoded. */
export type AssetListing = ReadonlyMap<string, { width: number; height: number } | null>;

const toHex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');

/**
 * Returns one issue per distinct off-palette RGB in the image, in the order the
 * colors first appear (row-major), with the pixel count and first position.
 */
export function findPaletteViolations(file: string, image: PixelImage): AssetIssue[] {
  const found = new Map<string, { count: number; x: number; y: number; alpha: number }>();
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const [r, g, b, a] = image.getPixel(x, y);
      if (a === 0 || isPaletteColor([r, g, b])) continue;
      const hex = toHex(r, g, b);
      const seen = found.get(hex);
      if (seen) seen.count++;
      else found.set(hex, { count: 1, x, y, alpha: a });
    }
  }
  return [...found].map(([color, { count, x, y, alpha }]) => ({
    kind: 'palette',
    file,
    color,
    message:
      `color ${color} is not in the Hollowmere_Palette ` +
      `(${count} pixel${count === 1 ? '' : 's'}, first at (${x},${y}) with alpha ${alpha})`,
  }));
}

/**
 * Reads a canonical 16-bit PCM WAV (44-byte header, as `encodeWav` writes) and
 * reports a bad header or a peak above 40% of full scale (Req 55.5).
 */
export function checkWavPeak(file: string, bytes: Uint8Array): AssetIssue[] {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const bad = (message: string): AssetIssue[] => [{ kind: 'unreadable', file, message }];
  if (
    buf.length < WAV_HEADER_BYTES ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WAVE' ||
    buf.toString('ascii', 36, 40) !== 'data' ||
    buf.readUInt16LE(20) !== 1 ||
    buf.readUInt16LE(34) !== 16
  ) {
    return bad('is not a 16-bit PCM WAV with a canonical header');
  }
  const dataBytes = Math.min(buf.readUInt32LE(40), buf.length - WAV_HEADER_BYTES);
  if (dataBytes < 2) return bad('has no audio samples');
  let peak = 0;
  for (let i = 0; i + 1 < dataBytes; i += 2) {
    peak = Math.max(peak, Math.abs(buf.readInt16LE(WAV_HEADER_BYTES + i)));
  }
  const level = peak / 32768;
  if (level > PHASE1_SOUND_MAX_PEAK) {
    return [
      {
        kind: 'size',
        file,
        message: `peaks at ${level.toFixed(3)} of full scale, expected at most ${PHASE1_SOUND_MAX_PEAK}`,
      },
    ];
  }
  return [];
}

function framesFor(idle: number): Array<['idle' | 'walk', number]> {
  const out: Array<['idle' | 'walk', number]> = [];
  for (let i = 0; i < idle; i++) out.push(['idle', i]);
  for (let i = 0; i < WALK_FRAMES; i++) out.push(['walk', i]);
  return out;
}

/**
 * Checks the required inventory (Req 29.6–29.9) and the 32×32 size rule
 * (Req 29.4) against a listing of PNG paths and sizes.
 */
export function checkInventory(listing: AssetListing): AssetIssue[] {
  const issues: AssetIssue[] = [];
  const has = (path: string): boolean => listing.has(path);
  const paths = [...listing.keys()];
  const hasAnyUnder = (dir: string): boolean => paths.some((p) => p.startsWith(`${dir}/`));
  const missing = (file: string, message: string): void => {
    issues.push({ kind: 'missing', file, message });
  };

  // Req 29.6: Body_Type idle (2–4) and walk (exactly 4) frames per direction.
  const idleCounts = new Map<string, number>();
  const idleKey = (body: BodyTypeId, dir: Direction): string => `${body}/${dir}`;
  for (const body of BODY_TYPES) {
    const dir = bodyDir(body);
    if (!hasAnyUnder(dir)) {
      missing(
        `${dir}/`,
        `Body_Type "${body}" has no frames (needs ${DIRECTIONS.length} directions x ` +
          `${IDLE_FRAMES_MIN}-${IDLE_FRAMES_MAX} idle and ${WALK_FRAMES} walk frames)`,
      );
      continue;
    }
    for (const direction of DIRECTIONS) {
      let idle = 0;
      while (has(bodyFramePath(body, direction, 'idle', idle))) idle++;
      for (let i = idle; i < IDLE_FRAMES_MIN; i++) {
        missing(
          bodyFramePath(body, direction, 'idle', i),
          `missing ${body} ${direction} idle frame ${i}`,
        );
      }
      if (idle > IDLE_FRAMES_MAX) {
        issues.push({
          kind: 'count',
          file: bodyFramePath(body, direction, 'idle', IDLE_FRAMES_MAX),
          message: `${body} ${direction} has ${idle} idle frames, expected ${IDLE_FRAMES_MIN}-${IDLE_FRAMES_MAX}`,
        });
      }
      idleCounts.set(
        idleKey(body, direction),
        Math.min(IDLE_FRAMES_MAX, Math.max(IDLE_FRAMES_MIN, idle)),
      );
      for (let i = 0; i < WALK_FRAMES; i++) {
        const path = bodyFramePath(body, direction, 'walk', i);
        if (!has(path)) missing(path, `missing ${body} ${direction} walk frame ${i}`);
      }
      if (has(bodyFramePath(body, direction, 'walk', WALK_FRAMES))) {
        issues.push({
          kind: 'count',
          file: bodyFramePath(body, direction, 'walk', WALK_FRAMES),
          message: `${body} ${direction} has more than ${WALK_FRAMES} walk frames`,
        });
      }
    }
  }

  // Req 29.7: at least 6 parts per kind, each with one frame per body/direction/frame.
  for (const kind of PART_KINDS) {
    const kindDir = partKindDir(kind);
    const partIds = [
      ...new Set(
        paths
          .filter((p) => p.startsWith(`${kindDir}/`))
          .map((p) => p.slice(kindDir.length + 1).split('/'))
          .filter((segments) => segments.length > 1)
          .map((segments) => segments[0] as string),
      ),
    ].sort();
    if (partIds.length < MIN_PARTS_PER_KIND) {
      issues.push({
        kind: 'count',
        file: `${kindDir}/`,
        message: `found ${partIds.length} ${kind}, need at least ${MIN_PARTS_PER_KIND}`,
      });
    }
    for (const partId of partIds) {
      for (const body of BODY_TYPES) {
        const dir = partDir(kind, partId, body);
        if (!hasAnyUnder(dir)) {
          missing(`${dir}/`, `${kind} part "${partId}" has no frames for Body_Type "${body}"`);
          continue;
        }
        for (const direction of DIRECTIONS) {
          const idle = idleCounts.get(idleKey(body, direction)) ?? IDLE_FRAMES_MIN;
          for (const [animation, frame] of framesFor(idle)) {
            const path = partFramePath(kind, partId, body, direction, animation, frame);
            if (!has(path)) {
              missing(
                path,
                `missing ${kind} "${partId}" ${body} ${direction} ${animation} frame ${frame}`,
              );
            }
          }
        }
      }
    }
  }

  // Req 29.8 and 29.9: effects and icons.
  for (const path of REQUIRED_EFFECTS) if (!has(path)) missing(path, 'missing required effect');
  for (const path of REQUIRED_ICONS) if (!has(path)) missing(path, 'missing required icon');

  // Req 55.1–55.4: Phase-1 icons, Name_Plate, and knock strip at their exact sizes.
  for (const [path, want] of REQUIRED_PHASE1_IMAGES) {
    if (!has(path)) {
      missing(path, `missing required asset (${want.width}x${want.height})`);
      continue;
    }
    const size = listing.get(path);
    if (size && (size.width !== want.width || size.height !== want.height)) {
      issues.push({
        kind: 'size',
        file: path,
        message: `is ${size.width}x${size.height}, expected ${want.width}x${want.height}`,
      });
    }
  }

  // Req 29.4: every Tile image and character frame is exactly 32×32.
  for (const [path, size] of listing) {
    if (!size || !mustBeFrameSized(path)) continue;
    if (size.width !== FRAME_SIZE || size.height !== FRAME_SIZE) {
      issues.push({
        kind: 'size',
        file: path,
        message: `is ${size.width}x${size.height}, expected ${FRAME_SIZE}x${FRAME_SIZE}`,
      });
    }
  }

  return issues;
}

/**
 * Runs every check on in-memory PNG contents keyed by `/`-separated path
 * relative to `assets/`. Returns issues sorted by file, then kind.
 */
export function checkAssetFiles(
  files: ReadonlyMap<string, Uint8Array>,
  /**
   * Every WAV under `assets/`; when given, required sounds are checked (Req 28.2, 55.5).
   * A map of file bytes also lets the Phase-1 sounds be checked for a valid header and peak.
   */
  wavFiles?: ReadonlySet<string> | ReadonlyMap<string, Uint8Array>,
): AssetIssue[] {
  const issues: AssetIssue[] = [];
  if (wavFiles) {
    for (const path of [...REQUIRED_SOUNDS, ...REQUIRED_PHASE1_SOUNDS]) {
      if (!wavFiles.has(path)) {
        issues.push({ kind: 'missing', file: path, message: 'missing required sound' });
      }
    }
    if (wavFiles instanceof Map) {
      for (const path of REQUIRED_PHASE1_SOUNDS) {
        const bytes = wavFiles.get(path);
        if (bytes) issues.push(...checkWavPeak(path, bytes));
      }
    }
  }
  const listing = new Map<string, { width: number; height: number } | null>();
  for (const [file, bytes] of files) {
    if (!file.endsWith('.png')) continue;
    const decoded = decodePng(bytes);
    if (!decoded.ok) {
      listing.set(file, null);
      issues.push({
        kind: 'unreadable',
        file,
        message: `cannot be decoded: ${decoded.error.field}: ${decoded.error.message}`,
      });
      continue;
    }
    const image = decoded.value;
    listing.set(file, { width: image.width, height: image.height });
    issues.push(...findPaletteViolations(file, image));
  }
  issues.push(...checkInventory(listing));
  return issues.sort((a, b) =>
    a.file === b.file ? a.kind.localeCompare(b.kind) : a.file < b.file ? -1 : 1,
  );
}

export function formatIssue(issue: AssetIssue): string {
  return `[${issue.kind}] ${issue.file}: ${issue.message}`;
}

/** Reads every PNG under `dir`, keyed by `/`-separated relative path. */
export function readPngFiles(dir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) {
        files.set(relative(dir, full).split(sep).join('/'), readFileSync(full));
      }
    }
  };
  walk(dir);
  return files;
}

/** Every WAV under `dir`, keyed by `/`-separated relative path. */
export function readWavNames(dir: string): Map<string, Uint8Array> {
  const names = new Map<string, Uint8Array>();
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.wav')) {
        names.set(relative(dir, full).split(sep).join('/'), readFileSync(full));
      }
    }
  };
  walk(dir);
  return names;
}

/** Repository root, resolved from this file's location (`scripts/src/`). */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function main(): Promise<void> {
  const assetsDir = join(REPO_ROOT, 'assets');
  // Wait for a running asset generation so a half-swapped tree is never read.
  try {
    await waitForLockClear(lockPathFor(assetsDir));
  } catch (e) {
    console.error(`assets:check: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
    return;
  }
  if (!existsSync(assetsDir)) {
    console.error(`assets:check: ${assetsDir} does not exist; run \`npm run assets\` first.`);
    process.exitCode = 1;
    return;
  }
  const files = readPngFiles(assetsDir);
  const issues = checkAssetFiles(files, readWavNames(assetsDir));
  if (issues.length === 0) {
    console.log(`assets:check: ${files.size} PNG file(s) passed every check.`);
    return;
  }
  for (const issue of issues) console.error(formatIssue(issue));
  const byKind = new Map<string, number>();
  for (const { kind } of issues) byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
  const summary = [...byKind].map(([kind, n]) => `${n} ${kind}`).join(', ');
  console.error(`assets:check: ${issues.length} issue(s) in ${files.size} PNG file(s): ${summary}`);
  process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((e: unknown) => {
    console.error('assets:check: unexpected error:', e);
    process.exitCode = 1;
  });
}
