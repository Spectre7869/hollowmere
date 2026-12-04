import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Validates: Requirements 34.11, 34.12

interface HookDef {
  name: string;
  trigger: string;
  matcher: string;
  action: { type: string; command: string };
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function load(file: string): HookDef[] {
  const parsed = JSON.parse(readFileSync(resolve(root, '.kiro', 'hooks', file), 'utf8')) as {
    version: string;
    hooks: HookDef[];
  };
  expect(parsed.version).toBe('v1');
  return parsed.hooks;
}

describe('regenerate-assets hook', () => {
  const hooks = load('regenerate-assets.json');

  it('fires on save and create of Asset_Generator scripts', () => {
    expect(hooks.map((h) => h.trigger).sort()).toEqual(['PostFileCreate', 'PostFileSave']);
  });

  it('runs the generator then the asset check', () => {
    for (const h of hooks) {
      expect(h.action.type).toBe('command');
      expect(h.action.command).toBe('npm run assets && npm run assets:check');
    }
  });

  it('matches generator scripts but not generated assets', () => {
    for (const h of hooks) {
      const re = new RegExp(h.matcher);
      expect(re.test('scripts/src/generators/tiles.ts')).toBe(true);
      expect(re.test('scripts\\src\\generators\\tiles.ts')).toBe(true);
      expect(re.test('client/src/App.tsx')).toBe(false);
      expect(re.test('assets/maps/x.json')).toBe(false);
      expect(re.test('assets/tiles/floor/x.png')).toBe(false);
    }
  });
});

describe('test-on-save hook', () => {
  const hooks = load('test-on-save.json');

  it('is a single PostFileSave command running vitest once', () => {
    expect(hooks).toHaveLength(1);
    expect(hooks[0]?.trigger).toBe('PostFileSave');
    expect(hooks[0]?.action.type).toBe('command');
    expect(hooks[0]?.action.command).toBe('npx vitest --run');
  });

  it('matches package sources but not assets or dependencies', () => {
    const re = new RegExp(hooks[0]?.matcher ?? '');
    expect(re.test('scripts/src/generators/tiles.ts')).toBe(true);
    expect(re.test('client/src/App.tsx')).toBe(true);
    expect(re.test('server/src/index.ts')).toBe(true);
    expect(re.test('shared/src/map.test.ts')).toBe(true);
    expect(re.test('assets/maps/x.json')).toBe(false);
    expect(re.test('node_modules/foo/src/x.ts')).toBe(false);
    expect(re.test('client/dist/x.js')).toBe(false);
  });
});
