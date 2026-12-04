/**
 * Asset_Generator runner (Req 29.1, 29.2, 29.3, 29.12). Run with `npm run assets`.
 *
 * Every registered generator script writes into a staging directory next to
 * `assets/`. Only when all scripts succeed is `assets/` replaced by the staging
 * directory. If any script fails, the runner reports the script name, deletes
 * the staging directory, exits non-zero, and leaves `assets/` untouched.
 *
 * When `assets/` itself cannot be renamed (EPERM/EBUSY/EACCES, typically a
 * Windows file watcher holding the folder open), the runner swaps the folder's
 * top-level entries instead and rolls them back if any move fails.
 *
 * The runner also writes `manifest.json`, mapping each generated file to the
 * script that produced it.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMapFile, printMapFile, type GameMap } from '@hollowmere/shared';
import { acquireLock, lockPathFor, type LockOptions } from './asset-lock';
import type { AssetGenerator, GeneratorContext } from './generator';
import { encodePng } from './png';
import { GENERATORS } from './registry';
import { createRng } from './rng';
import { encodeWav } from './wav';

export const MANIFEST_FILE = 'manifest.json';

export type RunResult =
  | { ok: true; files: readonly string[] }
  | {
      ok: false;
      /** Name of the failing generator script, or null if the final replace step failed. */
      failedScript: string | null;
      message: string;
    };

/** File-system operations used by the final swap; replaceable in tests to inject failures. */
export interface SwapFs {
  rename(from: string, to: string): void;
}

export interface RunOptions {
  generators: readonly AssetGenerator[];
  /** Absolute path of the assets directory to replace. */
  assetsDir: string;
  /** Defaults to `node:fs` `renameSync`. */
  fs?: SwapFs;
  /** Lock wait settings; defaults wait up to 120 s and clear locks older than 10 minutes. */
  lock?: LockOptions;
}

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEGMENT_RE = /^[a-z0-9][a-z0-9._-]*$/;

class AssetWriteError extends Error {}

/** Prints a Map_File with `printMapFile` and confirms it parses back (Req 7.6). */
export function printCheckedMapFile(path: string, map: GameMap): string {
  const text = printMapFile(map);
  const parsed = parseMapFile(text, path);
  if (!parsed.ok) {
    throw new AssetWriteError(`${parsed.error.field}: ${parsed.error.message}`);
  }
  return text;
}

function checkPath(path: string, ext: string): void {
  const segments = path.split('/');
  const valid =
    path.endsWith(ext) &&
    segments.every((s) => SEGMENT_RE.test(s) && s !== '.' && s !== '..' && !s.includes('..'));
  if (!valid) {
    throw new AssetWriteError(
      `invalid asset path "${path}": use lowercase relative segments joined by "/", ending in ${ext}`,
    );
  }
  if (path === MANIFEST_FILE) {
    throw new AssetWriteError(`"${MANIFEST_FILE}" is reserved for the runner`);
  }
}

/** Staging and backup directories sit next to `assets/` so renames stay on one volume. */
export function stagingDirFor(assetsDir: string): string {
  return `${assetsDir}.staging`;
}
export function backupDirFor(assetsDir: string): string {
  return `${assetsDir}.previous`;
}

/** Recovers from a run that was killed between the two renames of the swap. */
function recoverInterruptedSwap(assetsDir: string): void {
  const backup = backupDirFor(assetsDir);
  if (!existsSync(assetsDir) && existsSync(backup)) renameSync(backup, assetsDir);
  rmSync(backup, { recursive: true, force: true });
}

/** Errors that mean the directory is held open (e.g. by an IDE file watcher on Windows). */
const LOCKED_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function isLocked(e: unknown): boolean {
  return LOCKED_CODES.has((e as NodeJS.ErrnoException | undefined)?.code ?? '');
}

/**
 * Fallback swap when `assetsDir` itself cannot be renamed: moves its top-level
 * entries into `backup`, then the staging entries into `assetsDir`. On any
 * failure, every completed move is undone in reverse order and the error rethrown.
 */
function swapEntries(assetsDir: string, staging: string, backup: string, fs: SwapFs): void {
  mkdirSync(backup, { recursive: true });
  const moved: Array<[from: string, to: string]> = [];
  const move = (fromDir: string, toDir: string): void => {
    for (const name of readdirSync(fromDir)) {
      const pair: [string, string] = [join(fromDir, name), join(toDir, name)];
      fs.rename(...pair);
      moved.push(pair);
    }
  };
  try {
    move(assetsDir, backup);
    move(staging, assetsDir);
  } catch (e) {
    for (const [from, to] of moved.reverse()) fs.rename(to, from);
    throw e;
  }
}

/**
 * Runs every generator into staging, then swaps staging into `assetsDir`.
 * An exclusive lock file (`assets.lock`) is held for the whole run so that
 * overlapping runs (for example from a save hook) never share the scratch
 * directories; a second run waits for the first.
 */
export async function runAssetGenerator(options: RunOptions): Promise<RunResult> {
  const assetsDir = resolve(options.assetsDir);
  let release: () => void;
  try {
    release = await acquireLock(lockPathFor(assetsDir), options.lock);
  } catch (e) {
    return {
      ok: false,
      failedScript: null,
      message: e instanceof Error ? e.message : String(e),
    };
  }
  try {
    return await runLocked(options, assetsDir);
  } finally {
    release();
  }
}

async function runLocked(options: RunOptions, assetsDir: string): Promise<RunResult> {
  const staging = stagingDirFor(assetsDir);
  const backup = backupDirFor(assetsDir);

  recoverInterruptedSwap(assetsDir);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });

  const owners = new Map<string, string>();
  const seenNames = new Set<string>();

  for (const generator of options.generators) {
    const name = generator.name;
    try {
      if (!NAME_RE.test(name)) throw new AssetWriteError(`script name "${name}" is not kebab-case`);
      if (seenNames.has(name))
        throw new AssetWriteError(`script name "${name}" is registered twice`);
      seenNames.add(name);

      const write = (path: string, ext: string, bytes: Uint8Array | string): void => {
        checkPath(path, ext);
        const owner = owners.get(path);
        if (owner !== undefined) {
          throw new AssetWriteError(`"${path}" was already written by script "${owner}"`);
        }
        owners.set(path, name);
        const target = join(staging, ...path.split('/'));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes);
      };

      const ctx: GeneratorContext = {
        rng: createRng(name),
        writePng(path, image) {
          const png = encodePng(image);
          if (!png.ok) {
            throw new AssetWriteError(`${path}: ${png.error.field}: ${png.error.message}`);
          }
          write(path, '.png', png.value);
        },
        writeWav(path, samples, wavOptions) {
          const wav = encodeWav(samples, wavOptions);
          if (!wav.ok) {
            throw new AssetWriteError(`${path}: ${wav.error.field}: ${wav.error.message}`);
          }
          write(path, '.wav', wav.value);
        },
        writeJson(path, value) {
          write(path, '.json', JSON.stringify(value, null, 2) + '\n');
        },
        writeMapFile(path, map) {
          write(path, '.json', printCheckedMapFile(path, map));
        },
      };

      await generator.run(ctx);
    } catch (e) {
      rmSync(staging, { recursive: true, force: true });
      return { ok: false, failedScript: name, message: e instanceof Error ? e.message : String(e) };
    }
  }

  const files = [...owners.keys()].sort();
  const manifest = { files: Object.fromEntries(files.map((f) => [f, owners.get(f)])) };
  writeFileSync(join(staging, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + '\n');

  // Swap: assets -> backup, staging -> assets, then drop the backup. If assets/
  // itself is locked, swap its top-level entries instead (same end state).
  const fs = options.fs ?? { rename: renameSync };
  const hadAssets = existsSync(assetsDir);
  try {
    let renamedDir = false;
    if (hadAssets) {
      try {
        fs.rename(assetsDir, backup);
        renamedDir = true;
      } catch (e) {
        if (!isLocked(e)) throw e;
        swapEntries(assetsDir, staging, backup, fs);
      }
    }
    if (!hadAssets || renamedDir) {
      try {
        fs.rename(staging, assetsDir);
      } catch (e) {
        if (hadAssets) fs.rename(backup, assetsDir);
        throw e;
      }
    }
  } catch (e) {
    rmSync(staging, { recursive: true, force: true });
    // After a rollback the backup is empty; a non-empty one is kept rather than deleted.
    if (existsSync(backup) && readdirSync(backup).length === 0) rmdirSync(backup);
    return {
      ok: false,
      failedScript: null,
      message: `could not replace ${assetsDir}: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
  rmSync(backup, { recursive: true, force: true });
  rmSync(staging, { recursive: true, force: true });

  return { ok: true, files: [...files, MANIFEST_FILE].sort() };
}

/** Repository root, resolved from this file's location (`scripts/src/`). */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function main(): Promise<void> {
  const assetsDir = join(REPO_ROOT, 'assets');
  const result = await runAssetGenerator({ generators: GENERATORS, assetsDir });
  if (result.ok) {
    console.log(
      `Asset_Generator: ${GENERATORS.length} script(s) wrote ${result.files.length} file(s) to ${assetsDir}`,
    );
    return;
  }
  if (result.failedScript !== null) {
    console.error(`Asset_Generator: script "${result.failedScript}" failed: ${result.message}`);
  } else {
    console.error(`Asset_Generator: ${result.message}`);
  }
  console.error('Asset_Generator: assets/ was left unchanged.');
  process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((e: unknown) => {
    console.error('Asset_Generator: unexpected error:', e);
    process.exitCode = 1;
  });
}
