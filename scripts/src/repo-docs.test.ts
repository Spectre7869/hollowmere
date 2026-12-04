import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Validates: Requirements 34.13, 34.14, 34.15

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...parts: string[]): string => readFileSync(resolve(root, ...parts), 'utf8');

describe('repository docs', () => {
  it('KIRO.md has headings for specs, steering files, and hooks', () => {
    const kiro = read('KIRO.md');
    expect(kiro).toMatch(/^## Specs$/m);
    expect(kiro).toMatch(/^## Steering files$/m);
    expect(kiro).toMatch(/^## Agent hooks$/m);
  });

  it('README.md links to KIRO.md and has a demo video line', () => {
    const readme = read('README.md');
    expect(readme).toContain('](KIRO.md)');
    expect(readme).toMatch(/^## Demo video$/m);
    expect(readme).toMatch(/^## Deployment$/m);
  });

  it('product.md has a demo script timed for a 2:30 to 3:30 video', () => {
    const product = read('.kiro', 'steering', 'product.md');
    expect(product).toMatch(/^## Demo Script$/m);
    expect(product).toContain('between 2:30 and 3:30');
  });
});
