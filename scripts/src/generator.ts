/**
 * Contract between the Asset_Generator runner and each generator script.
 * A generator script owns one asset group (tiles, UI chrome, icons, characters,
 * sounds, ...) and writes its files only through the context, so every file in
 * `assets/` traces back to exactly one script (Req 29.1).
 */
import type { GameMap } from '@hollowmere/shared';
import type { Rng } from './rng';
import type { PixelImage } from './png';
import type { WavOptions } from './wav';

export interface GeneratorContext {
  /** RNG seeded from the script name; the same script always gets the same stream. */
  readonly rng: Rng;
  /** Writes a palette-checked PNG. Throws if the image has an off-palette pixel. */
  writePng(path: string, image: PixelImage): void;
  /** Writes a 16-bit PCM WAV file from float samples in [-1, 1]. */
  writeWav(path: string, samples: ArrayLike<number>, options?: WavOptions): void;
  /** Writes JSON (2-space indent, trailing newline), e.g. the part catalog. */
  writeJson(path: string, value: unknown): void;
  /**
   * Writes a Map_File printed by `printMapFile`. Throws if the printed file
   * does not parse back through `parseMapFile`.
   */
  writeMapFile(path: string, map: GameMap): void;
}

export interface AssetGenerator {
  /** kebab-case script name, reported on failure and recorded in the manifest. */
  readonly name: string;
  run(ctx: GeneratorContext): void | Promise<void>;
}
