import { createAssetLoader, type AssetLoader } from './asset-loader';

/** The asset loader for the running page: same origin, under Vite's configured base path. */
export function createBrowserAssetLoader(): AssetLoader {
  return createAssetLoader({ origin: window.location.origin, basePath: import.meta.env.BASE_URL });
}
