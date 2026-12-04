import 'dotenv/config';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { fileURLToPath } from 'node:url';
import { registerApiRoutes } from './api-routes';
import { createAttachmentService, startOrphanSweep } from './attachment-service';
import {
  MemoryAttachmentStore,
  PrismaAttachmentStore,
  type AttachmentStore,
} from './attachment-store';
import {
  createS3Client,
  LocalDiskBlobStore,
  MemoryBlobStore,
  S3BlobStore,
  type BlobStore,
} from './blob-store';
import { MemoryChatStore, type ChatStore } from './chat-store';
import {
  parseJoinRole,
  parseMediaMode,
  parseServerConfig,
  parseStoreMode,
  type BlobStoreConfig,
  type StoreMode,
} from './config';
import { createPrismaClient } from './db';
import { applyTrustProxy, registerHttpRoutes } from './http-routes';
import { MemoryLastPositionStore, type LastPositionStore } from './last-position-store';
import { createLiveKitGateway } from './livekit-gateway';
import { createOnlineRegistry } from './online-registry';
import { createMediaService } from './media-service';
import { MemorySessionStore } from './memory-session-store';
import { MemorySpaceStore } from './memory-space-store';
import { loadPartCatalog } from './part-catalog';
import { PrismaChatStore } from './prisma-chat-store';
import { PrismaLastPositionStore } from './prisma-last-position-store';
import { PrismaSessionStore } from './prisma-session-store';
import { PrismaSpaceStore } from './prisma-space-store';
import { createSessionService } from './session-service';
import type { SessionStore } from './session-store';
import { createSpaceRoom, SPACE_ROOM_NAME } from './space-room';
import { createSpaceService } from './space-service';
import type { SpaceStore } from './space-store';
import { loadTemplateCatalog } from './space-templates';

interface Stores {
  spaces: SpaceStore;
  sessions: SessionStore;
  positions: LastPositionStore;
  chats: ChatStore;
  attachments: AttachmentStore;
  /** Attachment bytes; chosen by HOLLOWMERE_BLOB_STORE independently of HOLLOWMERE_STORE. */
  blobs: BlobStore;
  close(): Promise<void>;
}

/** PostgreSQL through Prisma, or process memory for local development (HOLLOWMERE_STORE=memory). */
function createStores(
  mode: StoreMode,
  databaseUrl: string | null,
  blobStore: BlobStoreConfig,
): Stores {
  const blobs = createBlobStore(blobStore);
  if (mode === 'memory') {
    console.warn('[hollowmere] HOLLOWMERE_STORE=memory: all data is lost when the server stops.');
    return {
      spaces: new MemorySpaceStore(),
      sessions: new MemorySessionStore(),
      positions: new MemoryLastPositionStore(),
      chats: new MemoryChatStore(),
      attachments: new MemoryAttachmentStore(),
      blobs,
      close: async () => undefined,
    };
  }
  if (databaseUrl === null) throw new Error('DATABASE_URL is required');
  const prisma = createPrismaClient(databaseUrl);
  return {
    spaces: new PrismaSpaceStore(prisma),
    sessions: new PrismaSessionStore(prisma),
    positions: new PrismaLastPositionStore(prisma),
    chats: new PrismaChatStore(prisma),
    attachments: new PrismaAttachmentStore(prisma),
    blobs,
    close: () => prisma.$disconnect(),
  };
}

/** The default disk Blob_Store directory: `server/.blobs` (from `src/` or `dist/`). */
const DEFAULT_BLOB_DIR = fileURLToPath(new URL('../.blobs', import.meta.url));

/** The Blob_Store for Attachment bytes (HOLLOWMERE_BLOB_STORE). Logs no credentials. */
function createBlobStore(config: BlobStoreConfig): BlobStore {
  switch (config.kind) {
    case 'memory':
      console.warn('[hollowmere] HOLLOWMERE_BLOB_STORE=memory: attachments are lost on restart.');
      return new MemoryBlobStore();
    case 'disk': {
      const directory = config.directory ?? DEFAULT_BLOB_DIR;
      if (process.env['NODE_ENV'] === 'production') {
        console.warn(
          '[hollowmere] HOLLOWMERE_BLOB_STORE=disk in production: attachments stay on this ' +
            'host only; use s3 for more than one server or for ephemeral disks.',
        );
      }
      console.log(`[hollowmere] Attachment blobs: local disk at ${directory}`);
      return new LocalDiskBlobStore(directory);
    }
    case 's3':
      console.log(
        `[hollowmere] Attachment blobs: S3 bucket ${config.bucket} in ${config.region}` +
          (config.endpoint === null ? '' : ` at ${config.endpoint}`),
      );
      return new S3BlobStore(createS3Client(config), config.bucket);
  }
}

async function main(): Promise<void> {
  const storeMode = parseStoreMode(process.env);
  if (!storeMode.ok) {
    console.error(`[hollowmere] Invalid server configuration: ${storeMode.error.message}.`);
    process.exitCode = 1;
    return;
  }
  const mediaMode = parseMediaMode(process.env);
  if (!mediaMode.ok) {
    console.error(`[hollowmere] Invalid server configuration: ${mediaMode.error.message}.`);
    process.exitCode = 1;
    return;
  }
  const joinRole = parseJoinRole(process.env);
  if (!joinRole.ok) {
    console.error(`[hollowmere] Invalid server configuration: ${joinRole.error.message}.`);
    process.exitCode = 1;
    return;
  }
  const config = parseServerConfig(process.env, {
    requireDatabase: storeMode.value === 'postgres',
  });
  if (!config.ok) {
    // The message names the variable and rule only, never its value.
    console.error(
      `[hollowmere] Invalid server configuration: ${config.error.message}. ` +
        'Copy server/.env.example to server/.env and fill in the values.',
    );
    process.exitCode = 1;
    return;
  }

  // Validate the Template Map_Files once at startup, before accepting connections.
  const templates = await loadTemplateCatalog();
  if (!templates.ok) {
    console.error(`[hollowmere] Invalid Space Template: ${templates.error.message}`);
    process.exitCode = 1;
    return;
  }

  // The part catalog lists every valid Avatar_Config part id (Req 3.10).
  const catalog = await loadPartCatalog();
  if (!catalog.ok) {
    console.error(`[hollowmere] Invalid part catalog: ${catalog.error.message}`);
    process.exitCode = 1;
    return;
  }

  const { port, databaseUrl, allowedOrigins, livekit, trustProxy, publicOrigin, blobStore } =
    config.value;
  // One registry for the rooms (which update it) and the member list route (which reads it).
  const online = createOnlineRegistry();
  if (mediaMode.value === 'off') {
    console.warn('[hollowmere] HOLLOWMERE_MEDIA=off: no LiveKit tokens or subscriptions.');
  }
  // Token signing needs no network; LiveKit API failures are logged and retried, never fatal.
  const media = createMediaService({
    gateway: mediaMode.value === 'off' ? null : createLiveKitGateway(livekit),
  });
  const stores = createStores(storeMode.value, databaseUrl, blobStore);
  const spaceStore = stores.spaces;
  const spaces = createSpaceService({
    store: spaceStore,
    templates: templates.value,
    joinRole: joinRole.value,
  });
  const sessions = createSessionService({
    store: stores.sessions,
    spaces,
    catalog: catalog.value,
  });
  const attachments = createAttachmentService({
    attachments: stores.attachments,
    blobs: stores.blobs,
    chats: stores.chats,
  });
  // Unattached uploads older than 1 hour and failed blob deletes, every 10 minutes (Req 54.9).
  const orphanSweep = startOrphanSweep(attachments);

  const gameServer = new Server({
    transport: new WebSocketTransport(),
    express: (app) => {
      applyTrustProxy(app, trustProxy);
      registerHttpRoutes(app);
      registerApiRoutes(app, {
        sessions,
        spaces,
        members: spaceStore,
        chats: stores.chats,
        attachments,
        online,
        publicOrigin,
        allowedOrigins,
      });
    },
    greet: false,
  });
  // One authoritative room per Space: clients join with `{ spaceId }`.
  gameServer
    .define(
      SPACE_ROOM_NAME,
      createSpaceRoom({
        sessions,
        spaces: spaceStore,
        positions: stores.positions,
        catalog: catalog.value,
        profiles: stores.sessions,
        chats: stores.chats,
        attachments: stores.attachments,
        media,
        online,
        publicOrigin,
        allowedOrigins,
      }),
    )
    .filterBy(['spaceId']);
  gameServer.onShutdown(() => {
    orphanSweep.stop();
    return stores.close();
  });

  await gameServer.listen(port);
  console.log(`[hollowmere] World_Server listening on http://localhost:${port} (health: /health)`);
}

main().catch((error: unknown) => {
  console.error(
    '[hollowmere] Server failed to start:',
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
