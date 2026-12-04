/**
 * The Colyseus SpaceRoom: one authoritative room per Space, matched by the
 * `spaceId` join option (`filterBy(['spaceId'])`). This class only adapts
 * Colyseus lifecycle hooks and messages to `SpaceWorld`, which holds the game
 * logic and is tested without Colyseus.
 *
 * Disconnects (Colyseus 0.18 splits them into `onDrop`, `onReconnect`, `onLeave`):
 * - `onDrop` runs for a close without consent. A network drop keeps the Presence
 *   and allows reconnection for 10 s (`allowReconnection(client, 10)`). A tab or
 *   window close (WebSocket close code 1001, or 1000) is a leave (Req 26.4), so it
 *   does not allow reconnection and Colyseus goes straight on to `onLeave`.
 * - `onLeave` runs after a consented leave, a tab close, or an expired reconnection;
 *   it saves the last position and removes the Presence (Req 26.2, 26.5).
 *
 * Media: each room opens one `SpaceMedia` (media-service.ts). After a join the client
 * gets a `media:token` message with its LiveKit token, and `media:peers` whenever its
 * desired peer set changes and again after a reconnection.
 */
import {
  CloseCode,
  ErrorCode,
  Room,
  ServerError,
  type AuthContext,
  type Client,
} from '@colyseus/core';
import {
  BANNED_CLOSE_CODE,
  hasPermission,
  KICKED_CLOSE_CODE,
  MEDIA_PEERS_MESSAGE,
  MEDIA_TOKEN_MESSAGE,
  parseMapFile,
  SPACE_ROOM_NAME,
  WB_CLOSE_MESSAGE,
  WB_OPEN_MESSAGE,
  WB_UPDATE_MESSAGE,
  type GameMap,
  type PartCatalog,
} from '@hollowmere/shared';
import type { AttachmentStore } from './attachment-store';
import type { ChatStore } from './chat-store';
import type { LastPositionStore } from './last-position-store';
import { createModerationService, type ModerationService } from './moderation-service';
import { createMediaService, type MediaService, type SpaceMedia } from './media-service';
import type { OnlineRegistry } from './online-registry';
import { SpaceState } from './presence-schema';
import { authorizeJoin, type JoinAuthDeps, type JoinIdentity } from './space-room-auth';
import { isSpaceId, SPACE_NOT_FOUND_MESSAGE } from './space-service';
import type { SpaceStore } from './space-store';
import {
  AVATAR_MESSAGE,
  AVATAR_REJECTED_MESSAGE,
  CHAT_DELIVERY_MESSAGE,
  CHAT_MESSAGE,
  CHAT_REJECTED_MESSAGE,
  CORRECTION_MESSAGE,
  MOVE_MESSAGE,
  RECONNECT_GRACE_SECONDS,
  SpaceWorld,
  STATUS_MESSAGE,
  type Timers,
} from './space-world';
import type { SessionStore } from './session-store';
import { WhiteboardHub } from './whiteboard-hub';
import { createAdminActions } from './world-actions/admin-actions';
import type { WorldActionFactory } from './world-actions/context';
import { createQuickActions } from './world-actions/quick-actions';

export { SPACE_ROOM_NAME };
/** State patch interval: 50 ms is 20 patches per second, inside the 15–20 Hz window (Req 11.1). */
export const PATCH_RATE_MS = 50;

/**
 * Message handlers of the Phase-1 features. Each lives in its own file under world-actions/;
 * a later task appends its factory here and nothing else in this file changes.
 */
export const WORLD_ACTION_FACTORIES: readonly WorldActionFactory[] = [];

export interface SpaceRoomDeps extends JoinAuthDeps {
  spaces: Pick<SpaceStore, 'findMember' | 'findSpaceMap'>;
  positions: LastPositionStore;
  /** Valid Avatar_Config part ids, loaded at startup. */
  catalog: PartCatalog;
  /** Saves accepted look changes on the User record. */
  profiles: Pick<SessionStore, 'saveProfile'>;
  /** Everyone and Direct_Message history (Req 19.5). */
  chats: ChatStore;
  /** Attachment metadata for `chat` sends with `attachmentIds` (Req 54.7); omitted refuses them. */
  attachments?: Pick<AttachmentStore, 'findById' | 'attach'>;
  /** LiveKit tokens and subscriptions; omitted means media off (peer sets are still sent). */
  media?: MediaService;
  /** Role, kick, and ban rules; defaults to one over spaces when that is a full SpaceStore. */
  moderation?: ModerationService;
  /** PUBLIC_ORIGIN, the origin of the absolute Invite_Link sent after a rotation (Req 40.3). */
  publicOrigin?: string | null;
  /** Online Users per Space, shared with the member list; each room updates it on join and leave. */
  online?: OnlineRegistry;
  timers?: Timers;
  log?: (message: string) => void;
}

/** Close codes a browser uses when the page goes away on purpose. */
const LEAVE_CLOSE_CODES: ReadonlySet<number> = new Set([
  CloseCode.NORMAL_CLOSURE,
  CloseCode.GOING_AWAY,
]);

/** True when a close without the leave protocol message still means the User left (Req 26.4). */
export function isIntentionalClose(code: number | undefined): boolean {
  return code !== undefined && LEAVE_CLOSE_CODES.has(code);
}

/** Loads and parses the Space's own Map copy; null when the Space does not exist. */
export async function loadSpaceMap(
  spaces: Pick<SpaceStore, 'findSpaceMap'>,
  spaceId: string,
): Promise<GameMap | null> {
  const json = await spaces.findSpaceMap(spaceId);
  if (json === null || json === undefined) return null;
  const parsed = parseMapFile(JSON.stringify(json), `Space ${spaceId} map`);
  if (!parsed.ok) throw new Error(`stored map is invalid: ${parsed.error.message}`);
  return parsed.value;
}

type Reconnection = ReturnType<Room['allowReconnection']>;

export class SpaceRoom extends Room<{ state: SpaceState; metadata: { spaceId: string } }> {
  private world: SpaceWorld | null = null;
  /** Chalkboard Whiteboard docs and viewers of this Space (Req 25). */
  private whiteboards: WhiteboardHub | null = null;
  private media: SpaceMedia | null = null;
  private spaceId = '';
  private readonly reconnections = new Map<string, Reconnection>();

  /** Supplied by the subclass `createSpaceRoom` returns. */
  protected get deps(): SpaceRoomDeps {
    throw new Error('SpaceRoom must be created through createSpaceRoom');
  }

  override async onCreate(options: unknown): Promise<void> {
    const spaceId = (options as { spaceId?: unknown } | null)?.spaceId;
    if (typeof spaceId !== 'string' || !isSpaceId(spaceId)) {
      throw new ServerError(ErrorCode.MATCHMAKE_INVALID_CRITERIA, SPACE_NOT_FOUND_MESSAGE);
    }
    const map = await loadSpaceMap(this.deps.spaces, spaceId);
    if (map === null) {
      throw new ServerError(ErrorCode.MATCHMAKE_INVALID_CRITERIA, SPACE_NOT_FOUND_MESSAGE);
    }
    this.spaceId = spaceId;
    this.patchRate = PATCH_RATE_MS;
    this.state = new SpaceState();
    await this.setMetadata({ spaceId });
    this.world = new SpaceWorld({
      spaceId,
      map,
      state: this.state,
      positions: this.deps.positions,
      send: (sessionId, correction) => {
        this.clients.get(sessionId)?.send(CORRECTION_MESSAGE, correction);
      },
      catalog: this.deps.catalog,
      profiles: this.deps.profiles,
      rejectAvatar: (sessionId, rejection) => {
        this.clients.get(sessionId)?.send(AVATAR_REJECTED_MESSAGE, rejection);
      },
      onGraceExpired: (sessionId) => {
        // Close the Colyseus reconnection too, so it never outlives the Presence.
        this.reconnections.get(sessionId)?.reject(false);
      },
      media: {
        presenceChanged: () => this.media?.presenceChanged(),
        left: (userId) => this.media?.left(userId),
        eject: (userId) => this.media?.eject(userId),
        roleChanged: (userId) => this.media?.roleChanged(userId),
      },
      closeClient: (sessionId, code) => this.closeClient(sessionId, code),
      chats: this.deps.chats,
      ...(this.deps.attachments ? { attachments: this.deps.attachments } : {}),
      members: this.deps.spaces,
      sendChat: (sessionId, delivery) => {
        this.clients.get(sessionId)?.send(CHAT_DELIVERY_MESSAGE, delivery);
      },
      rejectChat: (sessionId, rejection) => {
        this.clients.get(sessionId)?.send(CHAT_REJECTED_MESSAGE, rejection);
      },
      sendMessage: (sessionId, type, payload) => {
        this.clients.get(sessionId)?.send(type, payload);
      },
      ...(this.deps.online ? { online: this.deps.online } : {}),
      ...(this.deps.timers ? { timers: this.deps.timers } : {}),
      ...(this.deps.log ? { log: this.deps.log } : {}),
    });
    const mediaService =
      this.deps.media ??
      createMediaService({ gateway: null, ...(this.deps.log ? { log: this.deps.log } : {}) });
    this.media = mediaService.openSpace({
      spaceId,
      map,
      presences: () => this.world?.mediaPresences() ?? [],
      canShareScreen: (userId) => {
        // The role cache of the session that owns the User's Presence (Req 52.8).
        const sessionId = this.world?.sessionOf(userId);
        const role = sessionId ? (this.world?.roleOf(sessionId) ?? null) : null;
        return role !== null && hasPermission(role, 'screen.share');
      },
      sendPeers: (userId, message) => {
        const sessionId = this.world?.sessionOf(userId);
        if (sessionId) this.clients.get(sessionId)?.send(MEDIA_PEERS_MESSAGE, message);
      },
    });
    this.onMessage(MOVE_MESSAGE, (client, message) => {
      this.world?.move(client.sessionId, message);
    });
    this.onMessage(STATUS_MESSAGE, (client, message) => {
      this.world?.status(client.sessionId, message);
    });
    this.onMessage(AVATAR_MESSAGE, (client, message) => {
      void this.world?.avatar(client.sessionId, message);
    });
    this.onMessage(CHAT_MESSAGE, (client, message) => {
      void this.world?.chat(client.sessionId, message);
    });
    this.registerActions(this.requireWorld(), map);
    this.whiteboards = new WhiteboardHub({
      chalkboardIds: map.objects.filter((o) => o.type === 'chalkboard').map((o) => o.id),
      send: (sessionId, type, payload) => this.clients.get(sessionId)?.send(type, payload),
      ...(this.deps.log ? { log: this.deps.log } : {}),
    });
    // Only Users placed in the World may view or edit a Whiteboard.
    const inWorld = (client: Client): boolean => this.world?.isConnected(client.sessionId) === true;
    this.onMessage(WB_OPEN_MESSAGE, (client, message) => {
      if (inWorld(client)) this.whiteboards?.open(client.sessionId, message);
    });
    this.onMessage(WB_UPDATE_MESSAGE, (client, message) => {
      if (inWorld(client)) this.whiteboards?.update(client.sessionId, message);
    });
    this.onMessage(WB_CLOSE_MESSAGE, (client, message) => {
      this.whiteboards?.close(client.sessionId, message);
    });
  }

  /** Runs on the WebSocket connection, whose upgrade request carries the session cookie. */
  override async onAuth(
    _client: Client,
    _options: unknown,
    context: AuthContext,
  ): Promise<JoinIdentity> {
    const result = await authorizeJoin(this.deps, this.spaceId, context.headers);
    if (!result.ok) throw new ServerError(ErrorCode.AUTH_FAILED, result.error.message);
    return result.value;
  }

  override async onJoin(client: Client): Promise<void> {
    const identity = client.auth as JoinIdentity;
    const { replacedSessionId } = await this.requireWorld().join(client.sessionId, identity);
    if (replacedSessionId !== null) this.kickClient(replacedSessionId);
    // Colyseus sends the joining client the full state, including every other Presence (Req 11.5).
    // The LiveKit token goes over this authenticated connection, bound to the placed Presence.
    const token = await this.media?.issueToken(identity.userId, identity.name);
    if (token && this.requireWorld().isConnected(client.sessionId)) {
      client.send(MEDIA_TOKEN_MESSAGE, token);
    }
  }

  override onDrop(client: Client, code?: number): void {
    // A kicked or banned session never gets a reconnect window (Req 38.1, 39.2).
    if (code === KICKED_CLOSE_CODE || code === BANNED_CLOSE_CODE) return;
    if (isIntentionalClose(code)) return; // Colyseus calls onLeave next.
    if (this.requireWorld().userOf(client.sessionId) === null) return;
    this.requireWorld().drop(client.sessionId);
    const reconnection = this.allowReconnection(client, RECONNECT_GRACE_SECONDS);
    this.reconnections.set(client.sessionId, reconnection);
    // Expiry is handled by onLeave; only keep the rejection from going unhandled.
    reconnection.catch(() => undefined);
  }

  override onReconnect(client: Client): void {
    this.reconnections.delete(client.sessionId);
    const world = this.requireWorld();
    if (!world.reconnect(client.sessionId)) {
      throw new ServerError(ErrorCode.MATCHMAKE_EXPIRED, 'reconnection window has closed');
    }
    // Messages sent while the connection was down are lost; send the current set again.
    const userId = world.userOf(client.sessionId);
    if (userId !== null) this.media?.resendPeers(userId);
  }

  override async onLeave(client: Client): Promise<void> {
    this.reconnections.delete(client.sessionId);
    this.whiteboards?.leave(client.sessionId);
    await this.requireWorld().leave(client.sessionId);
  }

  override async onDispose(): Promise<void> {
    this.media?.close();
    this.whiteboards?.dispose();
    if (this.world === null) return;
    this.world.dispose();
    await this.world.settled();
  }

  /** Registers every Phase-1 handler map with onMessage; the handler reads the sender's session. */
  private registerActions(world: SpaceWorld, map: GameMap): void {
    const factories = [
      ...WORLD_ACTION_FACTORIES,
      createQuickActions({ map, presences: () => world.mediaPresences() }),
    ];
    const moderation = this.moderation();
    if (moderation !== null) {
      factories.push(
        createAdminActions({
          moderation,
          origins: {
            publicOrigin: this.deps.publicOrigin ?? null,
            allowedOrigins: this.deps.allowedOrigins,
          },
          disconnectUser: (userId, reason) => world.disconnectUser(userId, reason),
          ...(this.media ? { media: this.media } : {}),
        }),
      );
    }
    for (const create of factories) {
      for (const [type, handler] of Object.entries(create(world.context))) {
        this.onMessage(type, (client, message) => {
          void Promise.resolve(handler(client.sessionId, message)).catch((error: unknown) => {
            world.context.log(`[hollowmere] handling ${type} failed: ${errorName(error)}`);
          });
        });
      }
    }
  }

  /** Closes one client with a code and ends its pending reconnection. */
  private closeClient(sessionId: string, code: number): void {
    this.reconnections.get(sessionId)?.reject(false);
    this.clients.get(sessionId)?.leave(code);
  }

  private moderation(): ModerationService | null {
    if (this.deps.moderation) return this.deps.moderation;
    const spaces = this.deps.spaces;
    if (!('transaction' in spaces)) return null;
    return createModerationService({ store: spaces as SpaceStore });
  }

  private requireWorld(): SpaceWorld {
    if (this.world === null) throw new Error('SpaceRoom is not created');
    return this.world;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}

/** A SpaceRoom class bound to the server's services, for `gameServer.define`. */
export function createSpaceRoom(deps: SpaceRoomDeps): typeof SpaceRoom {
  return class BoundSpaceRoom extends SpaceRoom {
    protected override get deps(): SpaceRoomDeps {
      return deps;
    }
  };
}
