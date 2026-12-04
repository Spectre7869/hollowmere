/**
 * The World_Server's per-Space game logic, independent of Colyseus so it can be
 * tested with in-memory stores and fake timers. `SpaceRoom` (space-room.ts) is a
 * thin adapter that forwards Colyseus lifecycle events and messages here.
 *
 * - `join`: places the Avatar with `chooseSpawnTile` and sets Status to Available
 *   (Req 5.1–5.3, 21.3). One Presence per User: a second join of the same User
 *   ends the first session as a leave.
 * - `move`: applies `requestMove` (adjacency, bounds, collision, then the 200 ms rate
 *   limit). Geometry rejections send the requester its authoritative position at once,
 *   once per request (Req 8.1–8.3); rate rejections are coalesced by
 *   `coalesceCorrection` into at most one correction per 150 ms (Req 8.8, 8.9).
 *   Each accepted step sets `inPrivateAreaId` from `privateAreaIdAt`, or '' outside
 *   every Private_Area (Req 18.1, 18.8); `join` sets it for the placed Tile as well.
 * - `status`: sets the Presence Status (Req 21.2); the state patch is the broadcast.
 *   An invalid value changes nothing, so nothing is broadcast, and the sender gets no
 *   reply (Req 21.6). The design (`onMessage('status')`: "validate and apply") defines
 *   no rejection message, and the client already shows the authoritative Status.
 * - `avatar`: a look change `{ name, avatarConfig }` while in the World (Req 3.5, 3.10,
 *   12.7). The name must pass `validateDisplayName` and the config `deserializeAvatar`
 *   against the part catalog. An invalid change is rejected with `avatar:rejected` to the
 *   sender only, and no Presence changes, so every User keeps the previous look. A valid
 *   change is saved on the User record first and applied to the Presence only after the
 *   save succeeds; the state patch is the broadcast (within one 50 ms patch). A failed save
 *   is a rejection too (field `profile`) and keeps the previous look: the Presence never
 *   shows a look the User record does not hold, so a rejoin shows the same look the room
 *   showed. Changes from one User are saved in the order they arrived.
 * - `chat`: the Chat_Service (Req 19). Validates the body with `validateChatBody`, then
 *   applies a lenient per-User rate limit (`chatRateCheck`, 5 messages per 2 s; the
 *   requirements set none, it only protects the room). Nearby goes to `nearbyRecipients`
 *   over the authoritative Presences within Proximity_Radius and is never stored.
 *   Everyone and Direct_Message are stored first and delivered only after the store
 *   succeeds; a Direct_Message needs a non-banned Space_Member recipient of this Space
 *   (`dmAllowed`) and reaches only the sender and the recipient. Every refusal is a
 *   `chat:rejected` to the sender only, echoing the send's `clientId`, and delivers
 *   nothing. An offline recipient reads a stored Direct_Message from the history endpoint.
 *   Everyone and Direct_Message sends may carry up to 3 `attachmentIds` (the sender's own
 *   unattached uploads in this Space; then the body may be empty). They are attached right
 *   after the insert, the message is removed again if that fails, and the delivery lists
 *   them in `attachments` (Req 54.1, 54.7).
 * - `drop` / `reconnect`: a dropped connection keeps Presence, position, and Status
 *   for 10 s (Req 11.6, 11.7, 21.7, 26.5, 26.6).
 * - `leave`: removes the Presence (the state patch is the removal broadcast) and
 *   saves the last Tile and direction; a failed save keeps the prior value (Req 26.2,
 *   26.4, 26.5, 26.7).
 * - Media: `join`, every accepted step, and every Status change call
 *   `media.presenceChanged()`; a leave that removes the Presence calls `media.left()`.
 *   The Media_Service (media-service.ts) reads `mediaPresences()` and owns LiveKit.
 */
import { randomUUID } from 'node:crypto';
import {
  CHAT_CHANNELS,
  CHAT_CLIENT_ID_MAX_LENGTH,
  CHAT_NOT_SENT_MESSAGE,
  CHAT_RATE_MESSAGE,
  CHAT_RECIPIENT_REJECTED_MESSAGE,
  chatRateCheck,
  chooseSpawnTile,
  coalesceCorrection,
  CORRECTION_WINDOW_MS,
  DEFAULT_PROXIMITY_CONFIG,
  DEFAULT_STATUS,
  deserializeAvatar,
  dmAllowed,
  err,
  INITIAL_CHAT_RATE,
  INITIAL_CORRECTION_STATE,
  INITIAL_STEP_RATE,
  isValidStatus,
  nearbyRecipients,
  nextCorrectionAt,
  ok,
  privateAreaIdAt,
  requestMove,
  ROLE_MESSAGE,
  serializeAvatar,
  BANNED_CLOSE_CODE,
  KICKED_CLOSE_CODE,
  SESSION_ENDED_MESSAGE,
  validateChatBody,
  validateDisplayName,
  ATTACHMENT_LIMITS,
  CHAT_BODY_MAX_LENGTH,
  CHAT_BODY_RULE_MESSAGE,
  FORBIDDEN_MESSAGE,
  hasPermission,
  type AvatarConfig,
  type AvatarRejection,
  type CardinalDirection,
  type ChatChannel,
  type ChatDelivery,
  type ChatRateState,
  type ChatRejection,
  type CorrectionState,
  type GameMap,
  type PartCatalog,
  type PositionCorrection,
  type Presence as MediaPresence,
  type RandomSource,
  type Result,
  type RoleUpdate,
  type SessionEnded,
  type SpaceRole,
  type Status,
  type StepRateState,
  type Tile,
} from '@hollowmere/shared';
import {
  ATTACH_REJECTED_MESSAGE,
  toAttachmentInfo,
  type AttachmentRecord,
  type AttachmentStore,
} from './attachment-store';
import type { ChatRecord, ChatStore } from './chat-store';
import type { LastPositionStore, SavedPosition } from './last-position-store';
import { createOnlineRegistry, type OnlineRegistry } from './online-registry';
import { createPermissionService, type PermissionService } from './permission-service';
import { PresenceSchema, type SpaceState } from './presence-schema';
import { ACCESS_DENIED_MESSAGE } from './session-service';
import { createRateLimits, type RateLimits } from './rate-limits';
import type { JoinIdentity } from './space-room-auth';
import type { SessionStore } from './session-store';
import type { SpaceStore } from './space-store';
import type { ActorSession, WorldContext } from './world-actions/context';

/** Rejection message when the User record could not be updated with a new look. */
export const LOOK_SAVE_FAILED_MESSAGE = 'Saving failed';

/** How long a dropped connection keeps its Presence (Req 11.6, 26.5). */
export const RECONNECT_GRACE_SECONDS = 10;
export const RECONNECT_GRACE_MS = RECONNECT_GRACE_SECONDS * 1000;
/** `session:ended` messages (Req 38.6, 39.4). */
export const KICKED_MESSAGE =
  'A Space admin removed you from the World. You can open the Invite_Link again.';
export const BANNED_MESSAGE = ACCESS_DENIED_MESSAGE;
/** Direction an Avatar faces when it enters the World (Req 5.6). */
export const SPAWN_DIRECTION: CardinalDirection = 'south';

// Message names and payloads live in `shared` so the client uses the same ones.
export {
  AVATAR_MESSAGE,
  AVATAR_REJECTED_MESSAGE,
  CHAT_DELIVERY_MESSAGE,
  CHAT_MESSAGE,
  CHAT_REJECTED_MESSAGE,
  CORRECTION_MESSAGE,
  MOVE_MESSAGE,
  STATUS_MESSAGE,
  type AvatarRejection,
  type PositionCorrection,
} from '@hollowmere/shared';

export interface TimerHandle {
  clear(): void;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): TimerHandle;
}

/** `setTimeout` from the global scope (faked by `vi.useFakeTimers()` in tests). */
export const SYSTEM_TIMERS: Timers = {
  setTimeout(fn, ms) {
    const handle = setTimeout(fn, ms);
    return { clear: () => clearTimeout(handle) };
  },
};

/**
 * What the world tells the Media_Service. The world calls these after the Presence
 * change is applied; the Media_Service reads Presence back and never writes it.
 */
export interface MediaHooks {
  /** A Presence was added, or its position, Status, or Private_Area changed. */
  presenceChanged(): void;
  /** The User left and its Presence is gone: close every call it has (Req 26.3). */
  left(userId: string): void;
  /** The User was kicked or banned: remove it from LiveKit and keep it out (Req 38.2, 39.2). */
  eject?(userId: string): void;
  /** The User's cached Role changed: re-apply its screen-share permission (Req 37.8, 52.8). */
  roleChanged?(userId: string): void;
}

export interface SpaceWorldDeps {
  spaceId: string;
  map: GameMap;
  state: SpaceState;
  positions: LastPositionStore;
  /** Delivers a correction to one connected session. */
  send: (sessionId: string, correction: PositionCorrection) => void;
  /** Valid Avatar_Config part ids (Req 3.10). */
  catalog: PartCatalog;
  /** Where accepted look changes are saved on the User record. */
  profiles: Pick<SessionStore, 'saveProfile'>;
  /** Delivers an `avatar:rejected` message to one session. */
  rejectAvatar: (sessionId: string, rejection: AvatarRejection) => void;
  /** Everyone and Direct_Message history (Req 19.5). */
  chats: ChatStore;
  /** Space_Member lookups for the Direct_Message recipient check (Req 19.4, 19.10). */
  members: Pick<SpaceStore, 'findMember'>;
  /** Attachment metadata for `chat` sends with `attachmentIds` (Req 54.7); omitted refuses them. */
  attachments?: Pick<AttachmentStore, 'findById' | 'attach'>;
  /** Delivers a `chat:message` to one session. */
  sendChat: (sessionId: string, delivery: ChatDelivery) => void;
  /** Delivers a `chat:rejected` to one session. */
  rejectChat: (sessionId: string, rejection: ChatRejection) => void;
  /** Delivers any other server message (`role`, `action:denied`, handler replies) to one session; omitted means dropped. */
  sendMessage?: (sessionId: string, type: string, payload: unknown) => void;
  /** Permission_Service; defaults to one over `members`. */
  permissions?: PermissionService;
  /** Per-User rate buckets; defaults to fresh ones on `now`. */
  limits?: RateLimits;
  /** Online Users per Space, updated on join and leave; defaults to a private registry. */
  online?: OnlineRegistry;
  /** Chat_Message id source; defaults to `randomUUID`. */
  newId?: () => string;
  /** Called when the grace window of a dropped session expires, after its leave. */
  onGraceExpired?: (sessionId: string) => void;
  /** Closes one session's connection with a WebSocket close code (kick and ban). */
  closeClient?: (sessionId: string, code: number) => void;
  /** Media_Service notifications; omitted means no media. */
  media?: MediaHooks;
  random?: RandomSource;
  /** Clock in ms; defaults to `Date.now`. */
  now?: () => number;
  timers?: Timers;
  /** Error sink; receives no request data. */
  log?: (message: string) => void;
}

interface Session {
  sessionId: string;
  userId: string;
  /** The Role of the Space_Member record, cached for this session (Req 35.7). */
  role: SpaceRole;
  connected: boolean;
  rate: StepRateState;
  correction: CorrectionState;
  correctionTimer: TimerHandle | null;
  graceTimer: TimerHandle | null;
}

export interface JoinOutcome {
  presence: PresenceSchema;
  /** A previous session of the same User that this join ended; the adapter disconnects it. */
  replacedSessionId: string | null;
}

export class SpaceWorld {
  private readonly sessions = new Map<string, Session>();
  /** userId → the session that owns that User's Presence. */
  private readonly owners = new Map<string, string>();
  /** userId → the in-flight save of that User's last position. */
  private readonly pendingSaves = new Map<string, Promise<void>>();
  /** userId → the in-flight save of that User's latest look change. */
  private readonly pendingLooks = new Map<string, Promise<void>>();
  /** userId → the in-flight store-and-deliver of that User's latest stored Chat_Message. */
  private readonly pendingChats = new Map<string, Promise<void>>();
  /** userId → accepted chat send times inside the rate window. */
  private readonly chatRates = new Map<string, ChatRateState>();
  private seq = 0;
  private readonly now: () => number;
  private readonly timers: Timers;
  private readonly random: RandomSource;
  private readonly log: (message: string) => void;
  /** What the handlers under `world-actions/` use. */
  readonly context: WorldContext;
  private readonly online: OnlineRegistry;

  constructor(private readonly deps: SpaceWorldDeps) {
    this.now = deps.now ?? Date.now;
    this.online = deps.online ?? createOnlineRegistry();
    this.timers = deps.timers ?? SYSTEM_TIMERS;
    this.random = deps.random ?? { next: Math.random };
    this.log = deps.log ?? ((message) => console.error(message));
    this.context = this.createContext();
  }

  get presences(): SpaceState['presences'] {
    return this.deps.state.presences;
  }

  presenceOf(userId: string): PresenceSchema | undefined {
    return this.presences.get(userId);
  }

  /** The session that owns the User's Presence, or null. */
  sessionOf(userId: string): string | null {
    return this.owners.get(userId) ?? null;
  }

  /** The User a known session belongs to, or null. */
  userOf(sessionId: string): string | null {
    return this.sessions.get(sessionId)?.userId ?? null;
  }

  /** The authoritative Presence fields the media decision uses (Req 13.6). */
  mediaPresences(): MediaPresence[] {
    const out: MediaPresence[] = [];
    this.presences.forEach((p) => {
      out.push({
        userId: p.userId,
        col: p.x,
        row: p.y,
        status: p.status,
        inPrivateAreaId: p.inPrivateAreaId,
        mapId: p.mapId,
      });
    });
    return out;
  }

  /** The cached Role of a known session, or null. */
  roleOf(sessionId: string): SpaceRole | null {
    return this.sessions.get(sessionId)?.role ?? null;
  }

  /**
   * Applies a changed Role to every session of the User and sends each connected one a
   * `role` message (Req 35.7, 35.10). Runs before the User's next message is evaluated.
   */
  setRole(userId: string, role: SpaceRole): void {
    for (const session of this.sessions.values()) {
      if (session.userId !== userId) continue;
      session.role = role;
      this.sendRole(session);
    }
    // After the cache is updated, so the Media_Service reads the new Role.
    this.deps.media?.roleChanged?.(userId);
  }

  /**
   * Ends every session of the User for a kick or ban (Req 38.1, 39.2): each connected
   * session gets `session:ended`, every session is closed with the reason's close code, the
   * Presence is removed like a leave (the state patch is the removal broadcast, with no
   * reconnect window), the last position is saved, and the User is ejected from media.
   * Resolves true when the User had a Presence.
   */
  async disconnectUser(userId: string, reason: SessionEnded['reason']): Promise<boolean> {
    const targets = [...this.sessions.values()].filter((s) => s.userId === userId);
    const presence = this.presences.get(userId);
    const last =
      presence === undefined
        ? null
        : { col: presence.x, row: presence.y, direction: presence.direction };
    const ended: SessionEnded = {
      reason,
      message: reason === 'kicked' ? KICKED_MESSAGE : BANNED_MESSAGE,
    };
    const code = reason === 'kicked' ? KICKED_CLOSE_CODE : BANNED_CLOSE_CODE;
    for (const session of targets) {
      if (session.connected) {
        this.deps.sendMessage?.(session.sessionId, SESSION_ENDED_MESSAGE, ended);
      }
      this.removePresence(session.sessionId);
      // Closing a dropped session too ends its pending reconnection.
      this.deps.closeClient?.(session.sessionId, code);
    }
    if (last !== null) this.deps.media?.left(userId);
    this.deps.media?.eject?.(userId);
    if (last !== null) await this.saveLastPosition(userId, last);
    return presence !== undefined;
  }

  /** True while `sessionId` owns a Presence and is connected. */
  isConnected(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    return session !== undefined && session.connected;
  }

  /**
   * Adds the User's Presence. Rejects when the Map has no usable Spawn_Area,
   * which a valid Map never has (Req 6.5, 6.8).
   */
  async join(sessionId: string, identity: JoinIdentity): Promise<JoinOutcome> {
    const { userId } = identity;
    // Wait for this User's previous leave to finish saving, so the saved position is current.
    await this.pendingSaves.get(userId);
    let saved: Tile | null = null;
    const live = this.presences.get(userId);
    if (live === undefined) {
      saved = await this.loadSavedPosition(userId);
    }

    // Re-read after the awaits: another session of this User may have joined meanwhile.
    let replacedSessionId: string | null = null;
    const ownerId = this.owners.get(userId);
    const current = this.presences.get(userId);
    if (ownerId !== undefined && ownerId !== sessionId && current !== undefined) {
      // The same User entered again (another tab, or a fresh join during the grace window):
      // the earlier session leaves from where it stood, and this entry starts there.
      saved = { col: current.x, row: current.y };
      replacedSessionId = ownerId;
      this.removePresence(ownerId);
    }

    const tile = chooseSpawnTile(this.deps.map, saved, this.random);
    if (!tile.ok) throw new Error(`cannot place Avatar: ${tile.error.message}`);

    const presence = new PresenceSchema({
      userId,
      mapId: this.deps.spaceId,
      x: tile.value.col,
      y: tile.value.row,
      direction: SPAWN_DIRECTION,
      status: DEFAULT_STATUS,
      inPrivateAreaId: this.privateAreaIdOf(tile.value),
      avatarConfig: this.canonicalLook(identity.avatarConfig),
      name: identity.name,
      seq: this.nextSeq(),
    });
    this.presences.set(userId, presence);
    this.owners.set(userId, sessionId);
    this.sessions.set(sessionId, {
      sessionId,
      userId,
      role: identity.role,
      connected: true,
      rate: INITIAL_STEP_RATE,
      correction: INITIAL_CORRECTION_STATE,
      correctionTimer: null,
      graceTimer: null,
    });
    this.online.add(this.deps.spaceId, userId);
    this.deps.media?.presenceChanged();
    const joined = this.sessions.get(sessionId);
    if (joined !== undefined) this.sendRole(joined);
    return { presence, replacedSessionId };
  }

  /** Handles one `move` message. Malformed messages are ignored without a reply. */
  move(sessionId: string, message: unknown): void {
    const session = this.sessions.get(sessionId);
    if (session === undefined || !session.connected) return;
    const presence = this.presences.get(session.userId);
    if (presence === undefined) return;
    const target = parseMoveTarget(message);
    if (target === null) return;

    const at = this.now();
    const current = { col: presence.x, row: presence.y };
    const { result, rate } = requestMove(this.deps.map, current, target, session.rate, at);
    session.rate = rate;
    if (result.ok) {
      presence.x = result.value.to.col;
      presence.y = result.value.to.row;
      presence.direction = result.value.direction;
      // Set on entering a Private_Area, cleared on leaving every one (Req 18.1, 18.8).
      presence.inPrivateAreaId = this.privateAreaIdOf(result.value.to);
      presence.seq = this.nextSeq();
      this.deps.media?.presenceChanged();
      return;
    }
    if (result.error.field === 'rate') {
      this.rateRejected(session, current, at);
      return;
    }
    // Adjacency, bounds, or collision: one correction per request, sent now (Req 8.1–8.3).
    this.sendCorrection(session, presence);
  }

  /**
   * Handles one `status` message `{ status }` (Req 21.2). A value that is not one of
   * the 4 Statuses, or a malformed message, is rejected: the previous Status stays,
   * no Presence field changes so no patch is broadcast, and no reply is sent (Req 21.6).
   * Setting the current Status again is a no-op and does not raise `seq`.
   */
  status(sessionId: string, message: unknown): void {
    const session = this.sessions.get(sessionId);
    if (session === undefined || !session.connected) return;
    const presence = this.presences.get(session.userId);
    if (presence === undefined) return;
    const status = parseStatus(message);
    if (status === null || status === presence.status) return;
    presence.status = status;
    presence.seq = this.nextSeq();
    this.deps.media?.presenceChanged();
  }

  /**
   * Handles one `avatar` message `{ name, avatarConfig }` (Req 3.5, 3.10, 12.7). Resolves
   * once the change is applied or rejected. A change equal to the current look and name
   * is a no-op: nothing is saved and `seq` does not rise.
   */
  avatar(sessionId: string, message: unknown): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session === undefined || !session.connected) return Promise.resolve();
    const { userId } = session;
    const presence = this.presences.get(userId);
    if (presence === undefined) return Promise.resolve();
    const change = parseAvatarChange(message, this.deps.catalog);
    if (!change.ok) {
      // Nothing changes, so every client keeps drawing the previous look (Req 3.10).
      this.deps.rejectAvatar(sessionId, change.error);
      return Promise.resolve();
    }
    const previous = this.pendingLooks.get(userId) ?? Promise.resolve();
    const job = previous
      .then(() => this.saveLook(sessionId, userId, change.value))
      .finally(() => {
        if (this.pendingLooks.get(userId) === job) this.pendingLooks.delete(userId);
      });
    this.pendingLooks.set(userId, job);
    return job;
  }

  /**
   * Handles one `chat` message (Req 19). Resolves once the message is delivered or
   * rejected. Nearby goes out at once to `nearbyRecipients` over the current Presences
   * and is never stored (Req 19.1, 19.2, 19.5). Everyone and Direct_Message are stored
   * first and delivered only after the store succeeds (Req 19.5, 19.11); one User's
   * stored messages are handled in the order they arrived. A malformed message that is
   * not an object is ignored without a reply.
   */
  chat(sessionId: string, message: unknown): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session === undefined || !session.connected) return Promise.resolve();
    const { userId } = session;
    const presence = this.presences.get(userId);
    if (presence === undefined) return Promise.resolve();
    const parsed = parseChatSend(message);
    if (parsed === null) return Promise.resolve();
    const { clientId } = parsed;
    const reject = (field: string, text: string): void =>
      this.deps.rejectChat(sessionId, { clientId, field, message: text });
    if (!parsed.send.ok) {
      reject(parsed.send.error.field, parsed.send.error.message);
      return Promise.resolve();
    }
    const at = this.now();
    const rate = chatRateCheck(this.chatRates.get(userId) ?? INITIAL_CHAT_RATE, at);
    this.chatRates.set(userId, rate.state);
    if (!rate.allowed) {
      reject('rate', CHAT_RATE_MESSAGE);
      return Promise.resolve();
    }

    const { channel, body, recipientId, attachmentIds } = parsed.send.value;
    if (attachmentIds.length > 0) {
      // Nearby is never stored, so it cannot carry Attachments (Req 54.1).
      if (channel === 'nearby') {
        reject('attachmentIds', ATTACHMENTS_NOT_ON_NEARBY_MESSAGE);
        return Promise.resolve();
      }
      if (!hasPermission(session.role, 'attachment.upload')) {
        reject('attachmentIds', FORBIDDEN_MESSAGE);
        return Promise.resolve();
      }
      if (this.deps.attachments === undefined) {
        reject('attachmentIds', ATTACH_REJECTED_MESSAGE);
        return Promise.resolve();
      }
    }
    const delivery: ChatDelivery = {
      id: (this.deps.newId ?? randomUUID)(),
      channel,
      senderId: userId,
      senderName: presence.name,
      senderAvatarConfig: presence.avatarConfig,
      recipientId: channel === 'dm' ? recipientId : '',
      body,
      createdAt: at,
    };
    if (channel === 'nearby') {
      // The Presences held at the moment the message arrives (Req 19.1).
      const all = this.mediaPresences();
      const sender = all.find((p) => p.userId === userId);
      if (sender === undefined) return Promise.resolve();
      const radius = DEFAULT_PROXIMITY_CONFIG.proximityRadius;
      const recipients = nearbyRecipients(sender, all, radius);
      this.deliver(recipients, delivery, userId, clientId);
      return Promise.resolve();
    }

    const previous = this.pendingChats.get(userId) ?? Promise.resolve();
    const job = previous
      .then(() => this.storeAndDeliver(delivery, attachmentIds, clientId, reject))
      .finally(() => {
        if (this.pendingChats.get(userId) === job) this.pendingChats.delete(userId);
      });
    this.pendingChats.set(userId, job);
    return job;
  }

  /**
   * The connection dropped without consent. The Presence, position, and Status stay
   * for the grace window (Req 11.7, 21.7); when it expires the User leaves (Req 11.6, 26.5).
   */
  drop(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session === undefined || !session.connected) return;
    session.connected = false;
    this.clearCorrection(session);
    session.graceTimer = this.timers.setTimeout(() => {
      session.graceTimer = null;
      void this.leave(sessionId).finally(() => this.deps.onGraceExpired?.(sessionId));
    }, RECONNECT_GRACE_MS);
  }

  /** The dropped session came back within the grace window. False when it is no longer known. */
  reconnect(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (session === undefined || session.connected) return false;
    session.graceTimer?.clear();
    session.graceTimer = null;
    session.connected = true;
    // A Role change while the connection was down was lost; send the current one (Req 35.10).
    this.sendRole(session);
    return true;
  }

  /**
   * The User left (leave action, tab close, or an expired grace window). Removes the
   * Presence now and resolves once the last position is saved or the save failed.
   */
  async leave(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session === undefined) return;
    const { userId } = session;
    const presence = this.presences.get(userId);
    const last =
      presence === undefined
        ? null
        : { col: presence.x, row: presence.y, direction: presence.direction };
    this.removePresence(sessionId);
    if (last === null) return;
    // Media closes before the save, so a failed or slow save never delays it (Req 26.7).
    if (!this.presences.has(userId)) this.deps.media?.left(userId);
    await this.saveLastPosition(userId, last);
  }

  /** Clears every timer; used when the room is disposed. */
  dispose(): void {
    for (const session of this.sessions.values()) {
      this.clearCorrection(session);
      session.graceTimer?.clear();
      session.graceTimer = null;
    }
  }

  /** Resolves when every in-flight save has finished. */
  async settled(): Promise<void> {
    await Promise.all([
      ...this.pendingSaves.values(),
      ...this.pendingLooks.values(),
      ...this.pendingChats.values(),
    ]);
  }

  /**
   * Checks a Direct_Message recipient, stores the message, and delivers it. Any refusal
   * or failure goes to the sender only, and nothing is delivered (Req 19.10, 19.11).
   */
  private async storeAndDeliver(
    delivery: ChatDelivery,
    attachmentIds: readonly string[],
    clientId: string,
    reject: (field: string, message: string) => void,
  ): Promise<void> {
    const { spaceId } = this.deps;
    const channel = delivery.channel === 'dm' ? 'dm' : 'everyone';
    try {
      if (channel === 'dm') {
        // A recipient in another Space has no Space_Member record here, so it is refused too.
        const [sender, recipient] = await Promise.all([
          this.deps.members.findMember(spaceId, delivery.senderId),
          this.deps.members.findMember(spaceId, delivery.recipientId),
        ]);
        if (sender === null || !dmAllowed(sender, recipient)) {
          reject('recipientId', CHAT_RECIPIENT_REJECTED_MESSAGE);
          return;
        }
      }
      // Checked before the insert so an ordinary refusal stores nothing; `attach` below
      // repeats the check atomically for a concurrent send of the same ids (Req 54.7).
      if (
        attachmentIds.length > 0 &&
        !(await this.attachmentsUsable(attachmentIds, delivery.senderId))
      ) {
        reject('attachmentIds', ATTACH_REJECTED_MESSAGE);
        return;
      }
      const record: ChatRecord = {
        id: delivery.id,
        spaceId,
        channel,
        senderId: delivery.senderId,
        recipientId: delivery.recipientId,
        body: delivery.body,
        createdAt: delivery.createdAt,
      };
      await this.deps.chats.insert(record, {
        name: delivery.senderName,
        avatarConfig: delivery.senderAvatarConfig,
      });
    } catch (error) {
      this.log(`[hollowmere] storing chat message failed: ${describeError(error)}`);
      reject('storage', CHAT_NOT_SENT_MESSAGE);
      return;
    }
    if (attachmentIds.length > 0) {
      // The message and its Attachments are one logical write: when attaching fails, the
      // message is removed again and nobody receives it.
      const owner = { spaceId, uploaderId: delivery.senderId };
      let attached: Result<AttachmentRecord[]>;
      try {
        attached = await this.deps.attachments!.attach(attachmentIds, delivery.id, owner);
      } catch (error) {
        this.log(`[hollowmere] attaching chat attachments failed: ${describeError(error)}`);
        await this.undoInsert(delivery.id);
        reject('storage', CHAT_NOT_SENT_MESSAGE);
        return;
      }
      if (!attached.ok) {
        await this.undoInsert(delivery.id);
        reject('attachmentIds', attached.error.message);
        return;
      }
      delivery = { ...delivery, attachments: attached.value.map(toAttachmentInfo) };
    }
    // Everyone reaches every connected User, inside Private_Areas too (Req 19.3); a
    // Direct_Message reaches only the sender and the recipient (Req 19.4, 19.9).
    const recipients =
      channel === 'dm' ? [delivery.senderId, delivery.recipientId] : [...this.owners.keys()];
    this.deliver(recipients, delivery, delivery.senderId, clientId);
  }

  /** Every id names an unattached upload of `senderId` in this Space (Req 54.7). */
  private async attachmentsUsable(ids: readonly string[], senderId: string): Promise<boolean> {
    const store = this.deps.attachments;
    if (store === undefined) return false;
    const rows = await Promise.all(ids.map((id) => store.findById(id)));
    return rows.every(
      (row) =>
        row !== null &&
        row.spaceId === this.deps.spaceId &&
        row.uploaderId === senderId &&
        row.messageId === null,
    );
  }

  /** Removes a message whose Attachments could not be attached; a failure is only logged. */
  private async undoInsert(messageId: string): Promise<void> {
    try {
      await this.deps.chats.delete(messageId);
    } catch (error) {
      this.log(`[hollowmere] removing an unsent chat message failed: ${describeError(error)}`);
    }
  }

  /** Sends the delivery once to each listed User's connected session; the sender's copy carries `clientId`. */
  private deliver(
    userIds: readonly string[],
    delivery: ChatDelivery,
    senderId: string,
    clientId: string,
  ): void {
    for (const userId of new Set(userIds)) {
      const sessionId = this.owners.get(userId);
      if (sessionId === undefined || !this.isConnected(sessionId)) continue;
      const copy = userId === senderId && clientId !== '' ? { ...delivery, clientId } : delivery;
      this.deps.sendChat(sessionId, copy);
    }
  }

  /** Sends the session its cached Role (Req 35.10). */
  private sendRole(session: Session): void {
    const update: RoleUpdate = { role: session.role };
    this.deps.sendMessage?.(session.sessionId, ROLE_MESSAGE, update);
  }

  private createContext(): WorldContext {
    const view = (s: Session): ActorSession => ({
      sessionId: s.sessionId,
      userId: s.userId,
      role: s.role,
    });
    const send = (sessionId: string, type: string, payload: unknown): void => {
      this.deps.sendMessage?.(sessionId, type, payload);
    };
    const connectedViews = (): ActorSession[] =>
      [...this.sessions.values()].filter((s) => s.connected).map(view);
    return {
      spaceId: this.deps.spaceId,
      now: this.now,
      log: this.log,
      permissions: this.deps.permissions ?? createPermissionService(this.deps.members),
      limits: this.deps.limits ?? createRateLimits(this.now),
      online: this.online,
      actor: (sessionId) => {
        const s = this.sessions.get(sessionId);
        return s !== undefined && s.connected ? view(s) : null;
      },
      sessionsOf: (userId) =>
        [...this.sessions.values()].filter((s) => s.userId === userId).map(view),
      presenceOf: (userId) => this.presences.get(userId),
      send,
      sendToUser: (userId, type, payload) => {
        for (const s of connectedViews()) if (s.userId === userId) send(s.sessionId, type, payload);
      },
      broadcast: (type, payload, filter) => {
        for (const s of connectedViews())
          if (filter === undefined || filter(s)) send(s.sessionId, type, payload);
      },
      setRole: (userId, role) => this.setRole(userId, role),
    };
  }

  /** The canonical `serializeAvatar` form of a stored look, or '' when it is not valid. */
  private canonicalLook(serialized: string): string {
    const config = deserializeAvatar(serialized, this.deps.catalog);
    return config.ok ? serializeAvatar(config.value) : '';
  }

  /** Saves a validated look on the User record, then shows it on the Presence. */
  private async saveLook(sessionId: string, userId: string, change: AvatarChange): Promise<void> {
    const serialized = serializeAvatar(change.avatarConfig);
    const current = this.presences.get(userId);
    if (current === undefined) return;
    if (current.avatarConfig === serialized && current.name === change.name) return;
    let saved = false;
    try {
      saved =
        (await this.deps.profiles.saveProfile(userId, change.name, change.avatarConfig)) !== null;
    } catch (error) {
      this.log(`[hollowmere] saving look failed: ${describeError(error)}`);
    }
    if (!saved) {
      // The User record and every client keep the previous look (Req 3.10).
      this.deps.rejectAvatar(sessionId, { field: 'profile', message: LOOK_SAVE_FAILED_MESSAGE });
      return;
    }
    // Re-read: the User may have left, or rejoined under a new Presence, during the save.
    const presence = this.presences.get(userId);
    if (presence === undefined) return;
    presence.avatarConfig = serialized;
    presence.name = change.name;
    presence.seq = this.nextSeq();
  }

  /** The id of the Private_Area containing the Tile, or '' when it is in none. */
  private privateAreaIdOf(tile: Tile): string {
    return privateAreaIdAt(this.deps.map, tile) ?? '';
  }

  private nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  /** Forgets the session and removes its User's Presence, saving nothing. */
  private removePresence(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session === undefined) return;
    this.clearCorrection(session);
    session.graceTimer?.clear();
    session.graceTimer = null;
    this.sessions.delete(sessionId);
    if (this.owners.get(session.userId) === sessionId) {
      this.owners.delete(session.userId);
      this.presences.delete(session.userId);
      this.online.remove(this.deps.spaceId, session.userId);
    }
  }

  private async loadSavedPosition(userId: string): Promise<Tile | null> {
    let saved: SavedPosition | null;
    try {
      saved = await this.deps.positions.findLastPosition(this.deps.spaceId, userId);
    } catch (error) {
      // Without the saved position the Avatar enters at the Spawn_Area (Req 5.1).
      this.log(`[hollowmere] loading last position failed: ${describeError(error)}`);
      return null;
    }
    return saved === null ? null : { col: saved.col, row: saved.row };
  }

  private saveLastPosition(
    userId: string,
    last: { col: number; row: number; direction: CardinalDirection },
  ): Promise<void> {
    const previous = this.pendingSaves.get(userId) ?? Promise.resolve();
    const save = previous
      .then(() => this.deps.positions.saveLastPosition(this.deps.spaceId, userId, last))
      .catch((error: unknown) => {
        // The store keeps the previous saved position (Req 26.7); the leave still completes.
        this.log(`[hollowmere] saving last position failed: ${describeError(error)}`);
      })
      .finally(() => {
        if (this.pendingSaves.get(userId) === save) this.pendingSaves.delete(userId);
      });
    this.pendingSaves.set(userId, save);
    return save;
  }

  private rateRejected(session: Session, authoritative: Tile, at: number): void {
    const step = coalesceCorrection(session.correction, { type: 'rejected', at, authoritative });
    session.correction = step.state;
    if (step.send !== null) {
      this.sendCurrentPosition(session);
      return;
    }
    this.scheduleCorrection(session);
  }

  private scheduleCorrection(session: Session): void {
    if (session.correctionTimer !== null) return;
    const due = nextCorrectionAt(session.correction, CORRECTION_WINDOW_MS);
    if (due === null) return;
    const delay = Math.max(0, due - this.now());
    session.correctionTimer = this.timers.setTimeout(() => {
      session.correctionTimer = null;
      if (!session.connected) return;
      const step = coalesceCorrection(session.correction, { type: 'tick', at: this.now() });
      session.correction = step.state;
      if (step.send !== null) this.sendCurrentPosition(session);
      else this.scheduleCorrection(session);
    }, delay);
  }

  private clearCorrection(session: Session): void {
    session.correctionTimer?.clear();
    session.correctionTimer = null;
    session.correction = INITIAL_CORRECTION_STATE;
  }

  /**
   * Sends the Presence's current Tile. Only accepted steps move the Presence, so this
   * equals the reducer's latest authoritative Tile unless a step was accepted since,
   * in which case the current Tile is the newer authoritative one.
   */
  private sendCurrentPosition(session: Session): void {
    const presence = this.presences.get(session.userId);
    if (presence !== undefined) this.sendCorrection(session, presence);
  }

  private sendCorrection(session: Session, presence: PresenceSchema): void {
    this.deps.send(session.sessionId, {
      col: presence.x,
      row: presence.y,
      direction: presence.direction,
      seq: presence.seq,
    });
  }
}

/** The target Tile of a `move` message `{ col, row }` with integer fields, or null. */
export function parseMoveTarget(message: unknown): Tile | null {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return null;
  const { col, row } = message as Record<string, unknown>;
  if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row)) return null;
  return { col: col as number, row: row as number };
}

/** The Status of a `status` message `{ status }` when it is a valid Status, or null. */
export function parseStatus(message: unknown): Status | null {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return null;
  const { status } = message as Record<string, unknown>;
  return isValidStatus(status) ? status : null;
}

/** A validated `avatar` message. */
export interface AvatarChange {
  /** Trimmed display name. */
  name: string;
  avatarConfig: AvatarConfig;
}

/**
 * Validates an `avatar` message `{ name, avatarConfig }`: the name with
 * `validateDisplayName` (Req 3.6) and the serialized config with `deserializeAvatar`
 * (Req 3.10). The first failing field is reported.
 */
export function parseAvatarChange(message: unknown, catalog: PartCatalog): Result<AvatarChange> {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) {
    return err('avatar', 'avatar message must be an object');
  }
  const { name, avatarConfig } = message as Record<string, unknown>;
  const displayName = validateDisplayName(name as string);
  if (!displayName.ok) return displayName;
  if (typeof avatarConfig !== 'string') {
    return err('avatarConfig', 'Avatar_Config must be a JSON string');
  }
  const config = deserializeAvatar(avatarConfig, catalog);
  if (!config.ok) return config;
  return ok({ name: displayName.value, avatarConfig: config.value });
}

/** A validated `chat` send. `recipientId` is '' except on `dm`. */
export interface ChatSend {
  channel: ChatChannel;
  body: string;
  recipientId: string;
  /** Distinct upload ids to attach, at most 3; empty when the send has none. */
  attachmentIds: string[];
}

export const ATTACHMENT_IDS_RULE_MESSAGE = `attachmentIds must list at most ${ATTACHMENT_LIMITS.maxPerMessage} different upload ids`;
export const ATTACHMENTS_NOT_ON_NEARBY_MESSAGE =
  'Attachments can be sent on Everyone, a channel, or a Direct_Message, not Nearby';
/** Longest accepted Attachment id; ids are UUIDs. */
const ATTACHMENT_ID_MAX_LENGTH = 64;

/** `attachmentIds` of a send: absent means none; otherwise up to 3 distinct short strings. */
function parseAttachmentIds(value: unknown): Result<string[]> {
  if (value === undefined) return ok([]);
  if (
    !Array.isArray(value) ||
    value.length > ATTACHMENT_LIMITS.maxPerMessage ||
    !value.every(
      (id): id is string =>
        typeof id === 'string' && id !== '' && id.length <= ATTACHMENT_ID_MAX_LENGTH,
    ) ||
    new Set(value).size !== value.length
  ) {
    return err('attachmentIds', ATTACHMENT_IDS_RULE_MESSAGE);
  }
  return ok([...value]);
}

/**
 * `validateChatBody`, except that a message with at least one Attachment may have an
 * empty or whitespace-only body (Req 19.6, 54.7). The 2000-character limit always holds.
 */
function validateSendBody(body: unknown, attachmentCount: number): Result<string> {
  if (
    attachmentCount > 0 &&
    typeof body === 'string' &&
    body.trim() === '' &&
    Array.from(body).length <= CHAT_BODY_MAX_LENGTH
  ) {
    return ok(body);
  }
  if (typeof body !== 'string') return err('body', CHAT_BODY_RULE_MESSAGE);
  return validateChatBody(body);
}

/** Longest accepted recipient id; User ids are UUIDs. */
const RECIPIENT_ID_MAX_LENGTH = 128;

/**
 * Validates a `chat` message `{ channel, body, recipientId?, clientId? }`. Returns null
 * when the message is not an object (no reply is possible without a `clientId`), and
 * otherwise the echoed `clientId` ('' when absent or not a short string) with the
 * channel, `validateChatBody` (Req 19.6), and `dm` recipient checks, first failure first.
 */
export function parseChatSend(
  message: unknown,
): { clientId: string; send: Result<ChatSend> } | null {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return null;
  const {
    channel,
    body,
    recipientId,
    attachmentIds: rawAttachmentIds,
    clientId: rawClientId,
  } = message as Record<string, unknown>;
  const clientId =
    typeof rawClientId === 'string' && rawClientId.length <= CHAT_CLIENT_ID_MAX_LENGTH
      ? rawClientId
      : '';
  const result = (send: Result<ChatSend>) => ({ clientId, send });
  if (
    typeof channel !== 'string' ||
    channel === 'channel' || // Topic_Channel sends arrive with the channel work (later tasks)
    !(CHAT_CHANNELS as readonly string[]).includes(channel)
  ) {
    return result(err('channel', 'channel must be nearby, everyone, or dm'));
  }
  const attachmentIds = parseAttachmentIds(rawAttachmentIds);
  if (!attachmentIds.ok) return result(attachmentIds);
  const validBody = validateSendBody(body, attachmentIds.value.length);
  if (!validBody.ok) return result(validBody);
  if (channel !== 'dm') {
    return result(
      ok({
        channel: channel as ChatChannel,
        body: validBody.value,
        recipientId: '',
        attachmentIds: attachmentIds.value,
      }),
    );
  }
  if (
    typeof recipientId !== 'string' ||
    recipientId === '' ||
    recipientId.length > RECIPIENT_ID_MAX_LENGTH
  ) {
    return result(err('recipientId', CHAT_RECIPIENT_REJECTED_MESSAGE));
  }
  return result(
    ok({ channel: 'dm', body: validBody.value, recipientId, attachmentIds: attachmentIds.value }),
  );
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? `${error.name} (${code})` : error.name;
}
