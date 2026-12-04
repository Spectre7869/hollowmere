/**
 * Runs one generator script in memory and returns what it wrote, keyed by
 * asset path. PNGs go through the same palette-checked `encodePng` as the
 * real runner, so an off-palette pixel fails here too, and Map_Files go
 * through the same print-and-reparse check. Used by generator tests.
 */
import { printCheckedMapFile } from './generate-assets';
import type { AssetGenerator, GeneratorContext } from './generator';
import { encodePng, PixelImage } from './png';
import { createRng } from './rng';

export interface CapturedAssets {
  images: Map<string, PixelImage>;
  json: Map<string, unknown>;
  wavs: Map<string, ArrayLike<number>>;
  /** Map_File text exactly as the runner would write it. */
  maps: Map<string, string>;
}

export async function captureGenerator(generator: AssetGenerator): Promise<CapturedAssets> {
  const captured: CapturedAssets = {
    images: new Map(),
    json: new Map(),
    wavs: new Map(),
    maps: new Map(),
  };
  const claim = (path: string): void => {
    if (
      captured.images.has(path) ||
      captured.json.has(path) ||
      captured.wavs.has(path) ||
      captured.maps.has(path)
    ) {
      throw new Error(`"${path}" written twice`);
    }
  };
  const ctx: GeneratorContext = {
    rng: createRng(generator.name),
    writePng(path, image) {
      claim(path);
      const png = encodePng(image);
      if (!png.ok) throw new Error(`${path}: ${png.error.field}: ${png.error.message}`);
      captured.images.set(
        path,
        new PixelImage(image.width, image.height, new Uint8Array(image.data)),
      );
    },
    writeWav(path, samples) {
      claim(path);
      captured.wavs.set(path, Array.from(samples));
    },
    writeJson(path, value) {
      claim(path);
      captured.json.set(path, JSON.parse(JSON.stringify(value)) as unknown);
    },
    writeMapFile(path, map) {
      claim(path);
      captured.maps.set(path, printCheckedMapFile(path, map));
    },
  };
  await generator.run(ctx);
  return captured;
}
