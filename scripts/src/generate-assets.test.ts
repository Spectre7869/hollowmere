import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { lockPathFor, waitForLockClear } from './asset-lock';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BONE, LAYER_NAMES, MOSS_GREEN, printMapFile, type GameMap } from '@hollowmere/shared';
import {
  MANIFEST_FILE,
  backupDirFor,
  runAssetGenerator,
  stagingDirFor,
  type SwapFs,
} from './generate-assets';
import type { AssetGenerator } from './generator';
import { PixelImage } from './png';

/** Reads every file under `dir` as a sorted map of relative path -> bytes. */
function snapshot(dir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.set(relative(dir, full).split('\\').join('/'), readFileSync(full));
    }
  };
  walk(dir);
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
}

const tiles: AssetGenerator = {
  name: 'tiles',
  run(ctx) {
    const img = new PixelImage(32, 32);
    for (let i = 0; i < 64; i++) img.setPixel(ctx.rng.int(0, 31), ctx.rng.int(0, 31), MOSS_GREEN);
    ctx.writePng('tiles/floor.png', img);
  },
};

const sounds: AssetGenerator = {
  name: 'sounds',
  run(ctx) {
    const samples = Array.from({ length: 64 }, () => ctx.rng.next() * 2 - 1);
    ctx.writeWav('sounds/click.wav', samples, { sampleRate: 8000 });
    ctx.writeJson('catalog/parts.json', { parts: ['hat'] });
  },
};

const offPalette: AssetGenerator = {
  name: 'broken-icons',
  run(ctx) {
    ctx.writePng('icons/ok.png', new PixelImage(4, 4));
    const bad = new PixelImage(4, 4);
    bad.setPixel(1, 1, '#ff00ff');
    ctx.writePng('icons/bad.png', bad);
  },
};

describe('runAssetGenerator', () => {
  let root: string;
  let assetsDir: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'hollowmere-assets-'));
    assetsDir = join(root, 'assets');
    mkdirSync(join(assetsDir, 'old'), { recursive: true });
    writeFileSync(join(assetsDir, 'old', 'previous.png'), 'previous contents');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('replaces assets/ with the generated files and a manifest on success', async () => {
    const result = await runAssetGenerator({ generators: [tiles, sounds], assetsDir });
    expect(result).toEqual({
      ok: true,
      files: ['catalog/parts.json', MANIFEST_FILE, 'sounds/click.wav', 'tiles/floor.png'],
    });
    expect([...snapshot(assetsDir).keys()]).toEqual(result.ok ? result.files : []);
    expect(existsSync(stagingDirFor(assetsDir))).toBe(false);

    const manifest = JSON.parse(readFileSync(join(assetsDir, MANIFEST_FILE), 'utf8'));
    expect(manifest.files).toEqual({
      'catalog/parts.json': 'sounds',
      'sounds/click.wav': 'sounds',
      'tiles/floor.png': 'tiles',
    });
  });

  it('produces byte-identical output across two runs', async () => {
    await runAssetGenerator({ generators: [tiles, sounds], assetsDir });
    const first = snapshot(assetsDir);
    await runAssetGenerator({ generators: [tiles, sounds], assetsDir });
    expect(snapshot(assetsDir)).toEqual(first);
  });

  it('names the failing script and leaves assets/ unchanged when a script throws', async () => {
    const before = snapshot(assetsDir);
    const failing: AssetGenerator = {
      name: 'characters',
      run() {
        throw new Error('boom');
      },
    };
    const result = await runAssetGenerator({ generators: [tiles, failing, sounds], assetsDir });
    expect(result).toEqual({ ok: false, failedScript: 'characters', message: 'boom' });
    expect(snapshot(assetsDir)).toEqual(before);
    expect(existsSync(stagingDirFor(assetsDir))).toBe(false);
  });

  it('fails the script that writes an off-palette pixel', async () => {
    const before = snapshot(assetsDir);
    const result = await runAssetGenerator({ generators: [tiles, offPalette], assetsDir });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failedScript).toBe('broken-icons');
    expect(result.message).toContain('icons/bad.png');
    expect(result.message).toContain('#ff00ff');
    expect(snapshot(assetsDir)).toEqual(before);
  });

  it('fails a script that overwrites another script’s file or uses an unsafe path', async () => {
    const clash: AssetGenerator = {
      name: 'clash',
      run(ctx) {
        ctx.writePng('tiles/floor.png', new PixelImage(1, 1));
      },
    };
    const escape: AssetGenerator = {
      name: 'escape',
      run(ctx) {
        const img = new PixelImage(1, 1);
        img.setPixel(0, 0, BONE);
        ctx.writePng('../outside.png', img);
      },
    };
    const clashResult = await runAssetGenerator({ generators: [tiles, clash], assetsDir });
    expect(clashResult.ok === false && clashResult.failedScript).toBe('clash');
    const escapeResult = await runAssetGenerator({ generators: [escape], assetsDir });
    expect(escapeResult.ok === false && escapeResult.failedScript).toBe('escape');
    expect(existsSync(join(root, 'outside.png'))).toBe(false);
  });

  it('writes Map_Files through printMapFile and fails a script whose map does not parse', async () => {
    const layers = Object.fromEntries(LAYER_NAMES.map((ln) => [ln, [0]])) as GameMap['layers'];
    const map: GameMap = { width: 1, height: 1, tileSize: 32, layers, objects: [], areas: [] };
    const good: AssetGenerator = {
      name: 'maps',
      run: (ctx) => ctx.writeMapFile('maps/tiny.json', map),
    };
    expect((await runAssetGenerator({ generators: [good], assetsDir })).ok).toBe(true);
    expect(readFileSync(join(assetsDir, 'maps', 'tiny.json'), 'utf8')).toBe(printMapFile(map));

    const before = snapshot(assetsDir);
    const bad: AssetGenerator = {
      name: 'bad-maps',
      run: (ctx) => ctx.writeMapFile('maps/bad.json', { ...map, width: 0 }),
    };
    const result = await runAssetGenerator({ generators: [bad], assetsDir });
    expect(result.ok === false && result.failedScript).toBe('bad-maps');
    expect(snapshot(assetsDir)).toEqual(before);
  });

  /** A rename that fails with EPERM for the top-level assets dir (and wherever `failOn` says). */
  function lockedAssetsFs(failOn?: (from: string, to: string) => boolean): SwapFs {
    return {
      rename(from, to) {
        if (from === assetsDir || failOn?.(from, to)) {
          throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}'`), {
            code: 'EPERM',
          });
        }
        renameSync(from, to);
      },
    };
  }

  it('swaps top-level entries when assets/ itself cannot be renamed', async () => {
    writeFileSync(join(assetsDir, '.gitkeep'), '');
    const fresh = mkdtempSync(join(root, 'fresh-'));
    const expected = await runAssetGenerator({
      generators: [tiles, sounds],
      assetsDir: join(fresh, 'assets'),
    });

    const result = await runAssetGenerator({
      generators: [tiles, sounds],
      assetsDir,
      fs: lockedAssetsFs(),
    });
    expect(result).toEqual(expected);
    expect(snapshot(assetsDir)).toEqual(snapshot(join(fresh, 'assets')));
    expect(existsSync(stagingDirFor(assetsDir))).toBe(false);
    expect(existsSync(backupDirFor(assetsDir))).toBe(false);
  });

  it('restores assets/ exactly when the entry swap fails partway', async () => {
    writeFileSync(join(assetsDir, '.gitkeep'), '');
    writeFileSync(join(assetsDir, MANIFEST_FILE), '{"files":{}}\n');
    const before = snapshot(assetsDir);
    const beforeEntries = readdirSync(assetsDir).sort();
    // Fail on the second staging entry moved into assets/, after the old entries left.
    let intoAssets = 0;
    const fs = lockedAssetsFs(
      (from) => from.startsWith(stagingDirFor(assetsDir)) && ++intoAssets === 2,
    );

    const result = await runAssetGenerator({ generators: [tiles, sounds], assetsDir, fs });
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.failedScript).toBeNull();
    expect(result.ok === false && result.message).toContain('EPERM');
    expect(readdirSync(assetsDir).sort()).toEqual(beforeEntries);
    expect(snapshot(assetsDir)).toEqual(before);
    expect(existsSync(stagingDirFor(assetsDir))).toBe(false);
    expect(existsSync(backupDirFor(assetsDir))).toBe(false);
  });

  it('creates assets/ when it does not exist yet', async () => {
    rmSync(assetsDir, { recursive: true, force: true });
    const result = await runAssetGenerator({ generators: [], assetsDir });
    expect(result).toEqual({ ok: true, files: [MANIFEST_FILE] });
    expect(existsSync(join(assetsDir, MANIFEST_FILE))).toBe(true);
  });
});

describe('runAssetGenerator lock', () => {
  let root: string;
  let assetsDir: string;
  let lockPath: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'hollowmere-lock-'));
    assetsDir = join(root, 'assets');
    lockPath = lockPathFor(assetsDir);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('serializes two overlapping runs', async () => {
    const events: string[] = [];
    const slow = (label: string): AssetGenerator => ({
      name: 'slow',
      async run(ctx) {
        events.push(`${label}:start`);
        await new Promise((r) => setTimeout(r, 150));
        ctx.writeJson('data/x.json', { label });
        events.push(`${label}:end`);
      },
    });
    const lock = { pollMs: 10 };
    const [a, b] = await Promise.all([
      runAssetGenerator({ generators: [slow('a')], assetsDir, lock }),
      runAssetGenerator({ generators: [slow('b')], assetsDir, lock }),
    ]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(events[0]!.endsWith(':start')).toBe(true);
    expect(events[1]).toBe(`${events[0]!.slice(0, 1)}:end`);
    expect(existsSync(lockPath)).toBe(false);
    expect(existsSync(stagingDirFor(assetsDir))).toBe(false);
    expect(existsSync(backupDirFor(assetsDir))).toBe(false);
  });

  it('releases the lock when a generator throws', async () => {
    const boom: AssetGenerator = {
      name: 'boom',
      run() {
        throw new Error('kaboom');
      },
    };
    const result = await runAssetGenerator({ generators: [boom], assetsDir });
    expect(result.ok).toBe(false);
    expect(existsSync(lockPath)).toBe(false);
    const next = await runAssetGenerator({ generators: [], assetsDir });
    expect(next.ok).toBe(true);
  });

  it('clears a stale lock whose age exceeds the limit', async () => {
    writeFileSync(lockPath, String(process.pid));
    const old = new Date(Date.now() - 11 * 60_000);
    utimesSync(lockPath, old, old);
    const result = await runAssetGenerator({ generators: [], assetsDir });
    expect(result.ok).toBe(true);
    expect(existsSync(lockPath)).toBe(false);
  });

  it('clears a lock whose owner process is dead', async () => {
    const child = spawnSync(process.execPath, ['-e', '']);
    writeFileSync(lockPath, String(child.pid));
    const result = await runAssetGenerator({ generators: [], assetsDir });
    expect(result.ok).toBe(true);
    expect(existsSync(lockPath)).toBe(false);
  });

  it('times out with a clear message when the lock stays held', async () => {
    writeFileSync(lockPath, String(process.ppid));
    const result = await runAssetGenerator({
      generators: [],
      assetsDir,
      lock: { timeoutMs: 100, pollMs: 10 },
    });
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.failedScript).toBeNull();
    expect(result.ok === false && result.message).toMatch(/timed out .*assets\.lock/);
    expect(existsSync(lockPath)).toBe(true);
    await expect(waitForLockClear(lockPath, { timeoutMs: 50, pollMs: 10 })).rejects.toThrow(
      /timed out/,
    );
  });
});
