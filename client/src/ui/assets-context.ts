import { createContext, useContext } from 'react';
import type { AssetLoader } from '../assets/asset-loader';

/** The allowlisted asset loader for React UI chrome. */
export const AssetsContext = createContext<AssetLoader | null>(null);

/**
 * CSS `url(...)` for a repository image, or undefined when there is no loader or the
 * allowlist refuses the path (the chrome then falls back to its CSS-only look).
 */
export function useImageUrl(relativePath: string): string | undefined {
  const assets = useContext(AssetsContext);
  if (assets === null) return undefined;
  const url = assets.url('image', relativePath);
  return url.ok ? `url("${url.value}")` : undefined;
}
