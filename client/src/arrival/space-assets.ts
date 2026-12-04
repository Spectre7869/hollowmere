import { err, ok, type Result } from '@hollowmere/shared';
import type { AssetLoader } from '../assets/asset-loader';
import { drawableTiles, loadWorldData, type WorldData } from '../game/world-data';

/**
 * Loads the Space assets the loader waits for (Req 1.1, 1.5, 1.8): the office Map_File,
 * the tile index, and every tile image it names, all through the allowlisted AssetLoader.
 * Any failure fails the whole load. The World_Renderer later reads the same files, which
 * the browser then serves from its cache.
 */
export async function loadSpaceAssets(assets: AssetLoader): Promise<Result<WorldData>> {
  const world = await loadWorldData(assets);
  if (!world.ok) return world;
  const paths = [
    ...new Set(
      drawableTiles(world.value.tiles).flatMap((t) => (t.image === null ? [] : [t.image])),
    ),
  ];
  const images = await Promise.all(paths.map((p) => assets.loadImage(p)));
  const failed = images.find((r) => !r.ok);
  if (failed !== undefined && !failed.ok) return err('assets', failed.error.message);
  return ok(world.value);
}
