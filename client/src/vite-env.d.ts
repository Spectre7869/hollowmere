/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** LiveKit signal URL for client media; see `client/src/media/media-config.ts`. */
  readonly VITE_LIVEKIT_URL?: string;
  /** World_Server https origin when it is cross-origin; see `client/src/net/server-url.ts`. */
  readonly VITE_WORLD_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
