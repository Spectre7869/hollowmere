import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { productionBuild } from './vite/production-build';
import { repoAssets } from './vite/repo-assets';

const clientDir = fileURLToPath(new URL('.', import.meta.url));
const repoAssetsDir = fileURLToPath(new URL('../assets', import.meta.url));
const deployDir = fileURLToPath(new URL('./dist/deploy', import.meta.url));

export default defineConfig(({ mode }) => ({
  base: '/',
  // client/public holds bundled fonts (served at /fonts/); repo assets are served at /assets/.
  publicDir: 'public',
  plugins: [
    react(),
    repoAssets(repoAssetsDir),
    // `vite build` requires VITE_LIVEKIT_URL (wss/https) and, if set, an https
    // VITE_WORLD_SERVER_URL; see deploy/README.md. Values come from client/.env* files or
    // the process environment.
    productionBuild(loadEnv(mode, clientDir, 'VITE_'), deployDir),
  ],
  // In dev the World_Server's HTTP API and Colyseus endpoints are proxied so the session
  // cookie is same-origin. The Host header is kept (no changeOrigin) so the server's Origin
  // check sees the Vite origin, which is in its default allowed origins. `/colyseus` carries
  // matchmaking (HTTP) and the room WebSocket; the prefix is stripped for the server, which
  // serves them at its root. In production the CDN does the same (deploy/client/).
  server: {
    proxy: {
      '/api': { target: 'http://localhost:2567' },
      '/colyseus': {
        target: 'http://localhost:2567',
        ws: true,
        rewrite: (path) => path.replace(/^\/colyseus/, ''),
      },
    },
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    // Keep Vite's hashed bundle files out of /assets/, which belongs to the repository assets.
    // Everything under /_app/ is content-hashed, so the CDN caches it as immutable.
    assetsDir: '_app',
    // Phaser is a large single module; it is split into its own lazy chunk.
    chunkSizeWarningLimit: 1600,
  },
}));
