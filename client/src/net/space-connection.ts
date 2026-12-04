/**
 * The client side of a SpaceRoom (Req 9.7, 9.8, 10.8, 11.5, 11.9). It has no Phaser or
 * React dependency: the World_Renderer and the UI talk to it only through the bus.
 *
 * - Every state patch is read into `PresenceUpdate`s and filtered by `applyPresenceUpdate`,
 *   so an update older than the latest applied one is dropped (Req 11.9).
 * - The local Presence's first appearance is announced as `presence:local`, so the local
 *   Avatar starts on the server's spawn Tile. Later local patches are announced too (for
 *   the name tag and status dot), and they and `correction` messages go through the
 *   prediction bookkeeping, which emits `movement:reconcile` when the Avatar must snap to
 *   the authoritative Tile (Req 9.8, 10.8).
 * - Each `movement:step` the Movement_Controller reports (already drawn, Req 9.7) is sent
 *   as a `move` request.
 * - Remote Presences are announced as `presence:remote` (with `added` for a newly seen
 *   Avatar, Req 11.5) and `presence:removed`.
 * - Spawn signal (Req 5.4–5.7, 11.7): `spawnedAt` records when a Presence was seen
 *   entering the World. The first state after joining, and the first state after this
 *   client reconnects, are a baseline: remote Presences in it were already in the Space,
 *   so they get `spawnedAt: null` (late viewer). A remote Presence first seen in a later
 *   patch has just entered. The local Presence always gets a `spawnedAt`, since the local
 *   User is the one arriving. A User who drops and reconnects within the grace window
 *   keeps their Presence (and a fresh join during the window replaces it under the same
 *   key in one patch), so other clients never see it added again and play no effect.
 * - `avatar:change` from the UI is sent as an `avatar` message; an `avatar:rejected` reply
 *   becomes an `avatar:rejected` bus event with the "look could not be saved" text (Req 3.10).
 * - `chat:send` from the Chat_Panel is sent as a `chat` message; `chat:message` and
 *   `chat:rejected` replies are checked and forwarded on the bus (Req 19, 20).
 * - `media:token` and `media:peers` messages are checked and forwarded on the bus for the
 *   client media controller; malformed payloads are dropped.
 * - The World_Renderer may start after the first state arrived; when it emits
 *   `world:ready`, the current Presences are announced again.
 * - P1 messages (Req 35, 38, 39): `role`, `action:denied`, `space:renamed`, and
 *   `members:changed` are checked and forwarded on the bus. `session:ended` is terminal:
 *   the connection stops (a consented leave, so the SDK never reconnects), then announces
 *   `session:ended` once; a close with the kick or ban code does the same if the message
 *   itself was missed.
 * - Quick interactions (Req 44 to 47): `wave:received`, `wave:shown`, `knock:heard`,
 *   `knock:result`, `ring:received`, and `reaction:shown` are checked and forwarded on the
 *   bus under the same names; `wave:send`, `knock:send`, `ring:send`, and `reaction:send`
 *   from the UI are sent as `wave`, `knock`, `ring`, and `reaction` messages.
 */
import {
  ACTION_DENIED_MESSAGE,
  ADMIN_BAN_MESSAGE,
  ADMIN_KICK_MESSAGE,
  ADMIN_RENAME_MESSAGE,
  ADMIN_RESULT_MESSAGE,
  ADMIN_ROLE_MESSAGE,
  ADMIN_ROTATE_INVITE_MESSAGE,
  ADMIN_UNBAN_MESSAGE,
  AVATAR_MESSAGE,
  AVATAR_REJECTED_MESSAGE,
  CHAT_DELIVERY_MESSAGE,
  CHAT_MESSAGE,
  CHAT_NOT_SENT_MESSAGE,
  CHAT_REJECTED_MESSAGE,
  CORRECTION_MESSAGE,
  BANNED_CLOSE_CODE,
  KICKED_CLOSE_CODE,
  LOOK_NOT_SAVED_MESSAGE,
  MEDIA_PEERS_MESSAGE,
  MEDIA_TOKEN_MESSAGE,
  MEMBERS_CHANGED_MESSAGE,
  MOVE_MESSAGE,
  ROLE_MESSAGE,
  serializeAvatar,
  SESSION_ENDED_MESSAGE,
  SPACE_RENAMED_MESSAGE,
  STATUS_MESSAGE,
  KNOCK_HEARD_MESSAGE,
  KNOCK_MESSAGE,
  KNOCK_RESULT_MESSAGE,
  REACTION_MESSAGE,
  REACTION_SHOWN_MESSAGE,
  RING_MESSAGE,
  RING_RECEIVED_MESSAGE,
  TRICK_OR_TREAT_MESSAGE,
  TRICK_OR_TREAT_RECEIVED_MESSAGE,
  type TrickOrTreatChoice,
  WAVE_MESSAGE,
  WAVE_RECEIVED_MESSAGE,
  WAVE_SHOWN_MESSAGE,
  type ActionDenied,
  type AdminResult,
  type SessionEnded,
  type SpaceRole,
  type Status,
  type AvatarChangeRequest,
  type AvatarConfig,
  type AvatarRejection,
  type CardinalDirection,
  type ChatSendRequest,
  type MediaPeers,
  type MediaToken,
  type MoveRequest,
  type ReactionIcon,
} from '@hollowmere/shared';
import type { AdminSendType, ClientEvents, EventBus, Unsubscribe } from '../bus';
import { parseChatDelivery, parseChatRejection } from '../chat/chat-wire';
import {
  checkPending,
  INITIAL_PREDICTION,
  onAuthoritativePatch,
  onCorrection,
  predictStep,
  startPrediction,
  type PredictionResult,
  type PredictionState,
} from './prediction';
import { applyPresenceUpdate, removePresence, type PresenceTable } from './presence';
import { readPresences, type SpaceStateLike } from './space-state';
import {
  isReactionIcon,
  parseKnockHeard,
  parseKnockResult,
  parseReactionShown,
  parseRingReceived,
  isTrickOrTreatChoice,
  parseTrickOrTreatReceived,
  parseWaveReceived,
  parseWaveShown,
} from './quick-actions-wire';
import {
  WB_ACK_MESSAGE,
  WB_REJECTED_MESSAGE,
  WB_SYNC_MESSAGE,
  WB_UPDATE_MESSAGE,
} from '@hollowmere/shared';

/** Server → client Whiteboard messages forwarded on the bus as `wb:message` (Req 25). */
const WB_INCOMING = [WB_SYNC_MESSAGE, WB_UPDATE_MESSAGE, WB_ACK_MESSAGE, WB_REJECTED_MESSAGE];

/** How often unanswered predicted steps are checked (see `PENDING_TIMEOUT_MS`). */
export const PENDING_CHECK_INTERVAL_MS = 100;

/** The parts of a joined Colyseus room the connection uses. */
export interface RoomLike {
  readonly state: unknown;
  onStateChange(callback: (state: unknown) => void): void;
  onMessage(type: string, callback: (payload: unknown) => void): () => void;
  send(type: string, payload: unknown): void;
  leave(consented?: boolean): Promise<unknown>;
  onLeave(callback: (code: number, reason?: string) => void): void;
  onDrop(callback: (code: number, reason?: string) => void): void;
  onReconnect(callback: () => void): void;
}

export interface IntervalTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface SpaceConnectionOptions {
  /** The local User's id, from the join response. */
  localUserId: string;
  /** Joins the SpaceRoom. */
  join: () => Promise<RoomLike>;
  bus: EventBus<ClientEvents>;
  /** Clock shared with the Movement_Controller (ms); defaults to `performance.now`. */
  now?: () => number;
  timers?: IntervalTimers;
}

const DEFAULT_TIMERS: IntervalTimers = {
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

const DIRECTIONS: ReadonlySet<string> = new Set(['north', 'south', 'west', 'east']);

/** A `correction` payload with integer fields and a valid direction, or null. */
export function parseCorrection(
  payload: unknown,
): { col: number; row: number; direction: CardinalDirection; seq: number } | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { col, row, direction, seq } = payload as Record<string, unknown>;
  if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row) || !Number.isSafeInteger(seq)) {
    return null;
  }
  if (typeof direction !== 'string' || !DIRECTIONS.has(direction)) return null;
  return {
    col: col as number,
    row: row as number,
    direction: direction as CardinalDirection,
    seq: seq as number,
  };
}

/** An `avatar:rejected` payload with string fields, or null. */
export function parseAvatarRejection(payload: unknown): AvatarRejection | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { field, message } = payload as Record<string, unknown>;
  if (typeof field !== 'string' || typeof message !== 'string') return null;
  return { field, message };
}

/** A `media:token` payload with non-empty string fields, or null. */
export function parseMediaToken(payload: unknown): MediaToken | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { token, room } = payload as Record<string, unknown>;
  if (typeof token !== 'string' || token === '' || typeof room !== 'string' || room === '') {
    return null;
  }
  return { token, room };
}

/** A `media:peers` payload whose `peers` is an array of strings, or null. */
export function parseMediaPeers(payload: unknown): MediaPeers | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { peers } = payload as Record<string, unknown>;
  if (!Array.isArray(peers) || !peers.every((p) => typeof p === 'string')) return null;
  return { peers: [...(peers as string[])] };
}

const ROLES: ReadonlySet<string> = new Set(['OWNER', 'ADMIN', 'MEMBER', 'GUEST']);
const DENIAL_REASONS: ReadonlySet<string> = new Set([
  'forbidden',
  'invalid',
  'conflict',
  'not_found',
  'rate',
  'dnd',
]);

/** A `role` payload `{ role }` with a known Role, or null. */
export function parseRoleUpdate(payload: unknown): SpaceRole | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { role } = payload as Record<string, unknown>;
  return typeof role === 'string' && ROLES.has(role) ? (role as SpaceRole) : null;
}

/**
 * An `action:denied` payload with a known reason and a non-empty message, or null. Only
 * the fields the protocol defines are kept, so the letter shows what the server said.
 */
export function parseActionDenied(payload: unknown): ActionDenied | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { action, reason, field, message, retryAfterMs } = payload as Record<string, unknown>;
  if (typeof action !== 'string' || typeof reason !== 'string' || !DENIAL_REASONS.has(reason)) {
    return null;
  }
  if (typeof message !== 'string' || message === '') return null;
  const denied: ActionDenied = { action, reason: reason as ActionDenied['reason'], message };
  if (typeof field === 'string') denied.field = field;
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs)) {
    denied.retryAfterMs = retryAfterMs;
  }
  return denied;
}

/** A `session:ended` payload with reason `kicked` or `banned`, or null. */
export function parseSessionEnded(payload: unknown): SessionEnded | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { reason, message } = payload as Record<string, unknown>;
  if (reason !== 'kicked' && reason !== 'banned') return null;
  return { reason, message: typeof message === 'string' ? message : '' };
}

/** A `space:renamed` payload with a non-empty name, or null. */
export function parseSpaceRenamed(payload: unknown): { name: string } | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { name } = payload as Record<string, unknown>;
  return typeof name === 'string' && name !== '' ? { name } : null;
}

/** An `admin:result` payload `{ action, ok: true, inviteLink? }`, or null. */
export function parseAdminResult(payload: unknown): AdminResult | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { action, ok, inviteLink } = payload as Record<string, unknown>;
  if (typeof action !== 'string' || action === '' || ok !== true) return null;
  const result: AdminResult = { action, ok: true };
  if (typeof inviteLink === 'string' && inviteLink !== '') result.inviteLink = inviteLink;
  return result;
}

/** The admin messages the connection sends on `admin:send`; anything else is dropped. */
const ADMIN_SEND_TYPES: ReadonlySet<string> = new Set<AdminSendType>([
  ADMIN_ROLE_MESSAGE,
  ADMIN_KICK_MESSAGE,
  ADMIN_BAN_MESSAGE,
  ADMIN_UNBAN_MESSAGE,
  ADMIN_RENAME_MESSAGE,
  ADMIN_ROTATE_INVITE_MESSAGE,
]);

/** Shown when an admin message cannot be sent because the World connection is down. */
export const ADMIN_NOT_CONNECTED_MESSAGE = 'You are not connected to the World. Try again.';

export class SpaceConnection {
  private room: RoomLike | null = null;
  private table: PresenceTable = new Map();
  /** When each Presence was seen entering the World; absent for baseline Presences. */
  private readonly spawnedAt = new Map<string, number>();
  /** True until the next state is applied after joining or reconnecting. */
  private baseline = true;
  private prediction: PredictionState = INITIAL_PREDICTION;
  private stopped = false;
  private readonly unsubscribers: Unsubscribe[] = [];
  private interval: unknown = null;
  private readonly now: () => number;
  private readonly timers: IntervalTimers;

  constructor(private readonly options: SpaceConnectionOptions) {
    this.now = options.now ?? (() => performance.now());
    this.timers = options.timers ?? DEFAULT_TIMERS;
  }

  /** Joins the room. Resolves once joined; a failed join emits `net:connection` and resolves. */
  async start(): Promise<void> {
    const { bus } = this.options;
    bus.emit('net:connection', { state: 'connecting' });
    let room: RoomLike;
    try {
      room = await this.options.join();
    } catch (error) {
      if (!this.stopped) {
        bus.emit('net:connection', { state: 'disconnected', message: describe(error) });
      }
      return;
    }
    if (this.stopped) {
      void room.leave(true).catch(() => undefined);
      return;
    }
    this.room = room;
    room.onStateChange((state) => this.syncState(state as SpaceStateLike));
    this.unsubscribers.push(
      room.onMessage(CORRECTION_MESSAGE, (payload) => this.handleCorrection(payload)),
      room.onMessage(AVATAR_REJECTED_MESSAGE, (payload) => this.handleAvatarRejected(payload)),
      room.onMessage(MEDIA_TOKEN_MESSAGE, (payload) => {
        const token = parseMediaToken(payload);
        if (token !== null && !this.stopped) bus.emit('media:token', token);
      }),
      room.onMessage(MEDIA_PEERS_MESSAGE, (payload) => {
        const peers = parseMediaPeers(payload);
        if (peers !== null && !this.stopped) bus.emit('media:peers', peers);
      }),
      room.onMessage(CHAT_DELIVERY_MESSAGE, (payload) => {
        const message = parseChatDelivery(payload);
        if (message !== null && !this.stopped) bus.emit('chat:message', message);
      }),
      room.onMessage(CHAT_REJECTED_MESSAGE, (payload) => {
        const rejection = parseChatRejection(payload);
        if (rejection !== null && !this.stopped) bus.emit('chat:rejected', rejection);
      }),
      room.onMessage(ROLE_MESSAGE, (payload) => {
        const role = parseRoleUpdate(payload);
        if (role !== null && !this.stopped) bus.emit('role:changed', { role });
      }),
      room.onMessage(ACTION_DENIED_MESSAGE, (payload) => {
        const denied = parseActionDenied(payload);
        if (denied !== null && !this.stopped) bus.emit('action:denied', denied);
      }),
      room.onMessage(SPACE_RENAMED_MESSAGE, (payload) => {
        const renamed = parseSpaceRenamed(payload);
        if (renamed !== null && !this.stopped) bus.emit('space:renamed', renamed);
      }),
      room.onMessage(MEMBERS_CHANGED_MESSAGE, () => {
        if (!this.stopped) bus.emit('members:changed', {});
      }),
      room.onMessage(ADMIN_RESULT_MESSAGE, (payload) => {
        const result = parseAdminResult(payload);
        if (result !== null && !this.stopped) bus.emit('admin:result', result);
      }),
      room.onMessage(SESSION_ENDED_MESSAGE, (payload) => this.handleSessionEnded(payload)),
      ...this.routeQuickActions(room),
    );
    room.onDrop(() => {
      if (!this.stopped) bus.emit('net:connection', { state: 'reconnecting' });
    });
    room.onReconnect(() => {
      if (this.stopped) return;
      // Presences that entered while this client was away are late arrivals here (Req 5.7).
      this.baseline = true;
      bus.emit('net:connection', { state: 'connected' });
    });
    room.onLeave((code) => {
      if (this.stopped) return;
      if (code === KICKED_CLOSE_CODE || code === BANNED_CLOSE_CODE) {
        this.endSession({
          reason: code === KICKED_CLOSE_CODE ? 'kicked' : 'banned',
          message: '',
        });
        return;
      }
      bus.emit('net:connection', { state: 'disconnected', message: `closed (${code})` });
    });
    this.unsubscribers.push(
      bus.on('movement:step', (step) => this.sendStep(step.to, step.at)),
      bus.on('avatar:change', ({ name, avatarConfig }) => this.sendAvatar(name, avatarConfig)),
      bus.on('chat:send', (request) => this.sendChat(request)),
      bus.on('status:set', ({ status }) => this.sendStatus(status)),
      bus.on('admin:send', ({ type, payload }) => this.sendAdmin(type, payload)),
      bus.on('wave:send', ({ targetId }) => this.sendWave(targetId)),
      bus.on('knock:send', ({ areaId }) => this.sendKnock(areaId)),
      bus.on('ring:send', ({ targetId }) => this.sendRing(targetId)),
      bus.on('reaction:send', ({ icon }) => this.sendReaction(icon)),
      bus.on('trickortreat:send', ({ to, choice }) => this.sendTrickOrTreat(to, choice)),
      bus.on('world:ready', () => this.replay()),
    );
    this.routeWhiteboard(room);
    this.interval = this.timers.setInterval(
      () => this.checkPending(this.now()),
      PENDING_CHECK_INTERVAL_MS,
    );
    bus.emit('net:connection', { state: 'connected' });
    // The joined room already holds the full state, including every other Presence.
    this.syncState(room.state as SpaceStateLike);
  }

  /**
   * Whiteboard messages (Req 25): incoming `wb:*` messages go on the bus as `wb:message`;
   * `wb:send` from the open Whiteboard goes on the room only while it is connected (the
   * Whiteboard keeps unsent edits pending and resends them after a reconnect).
   */
  private routeWhiteboard(room: RoomLike): void {
    const { bus } = this.options;
    // Follows the connection's own `net:connection` events (drop, reconnect, leave).
    let linked = true;
    this.unsubscribers.push(
      bus.on('net:connection', ({ state }) => {
        linked = state === 'connected';
      }),
    );
    for (const type of WB_INCOMING) {
      this.unsubscribers.push(
        room.onMessage(type, (payload) => {
          if (!this.stopped) bus.emit('wb:message', { type, payload });
        }),
      );
    }
    this.unsubscribers.push(
      bus.on('wb:send', ({ type, payload }) => {
        if (!linked || this.stopped || this.room !== room) return;
        try {
          room.send(type, payload);
        } catch {
          // A send on a closing socket is lost; the Whiteboard resends unconfirmed updates.
        }
      }),
    );
  }

  /**
   * Quick-interaction messages (Req 44 to 47): each one is checked and forwarded on the bus
   * under the same name; malformed payloads are dropped.
   */
  private routeQuickActions(room: RoomLike): Unsubscribe[] {
    const { bus } = this.options;
    const forward = <K extends keyof ClientEvents>(
      type: K & string,
      parse: (payload: unknown) => ClientEvents[K] | null,
    ): Unsubscribe =>
      room.onMessage(type, (payload) => {
        const parsed = parse(payload);
        if (parsed !== null && !this.stopped) bus.emit(type, parsed);
      });
    return [
      forward(WAVE_RECEIVED_MESSAGE, parseWaveReceived),
      forward(WAVE_SHOWN_MESSAGE, parseWaveShown),
      forward(KNOCK_HEARD_MESSAGE, parseKnockHeard),
      forward(KNOCK_RESULT_MESSAGE, parseKnockResult),
      forward(RING_RECEIVED_MESSAGE, parseRingReceived),
      forward(REACTION_SHOWN_MESSAGE, parseReactionShown),
      forward(TRICK_OR_TREAT_RECEIVED_MESSAGE, parseTrickOrTreatReceived),
    ];
  }

  /** Sends a Wave at `targetId` (Req 44.1). The server checks the target and the rate. */
  sendWave(targetId: string): void {
    if (typeof targetId !== 'string' || targetId === '') return;
    this.sendQuick(WAVE_MESSAGE, { targetId });
  }

  /** Sends a Knock on the Private_Area named `areaId` (Req 45.2). */
  sendKnock(areaId: string): void {
    if (typeof areaId !== 'string' || areaId === '') return;
    this.sendQuick(KNOCK_MESSAGE, { areaId });
  }

  /** Sends a Ring to `targetId` (Req 46.1). */
  sendRing(targetId: string): void {
    if (typeof targetId !== 'string' || targetId === '') return;
    this.sendQuick(RING_MESSAGE, { targetId });
  }

  /** Answers a Knock with a treat or a trick for the knocker `to` (Req 59.6). */
  sendTrickOrTreat(to: string, choice: TrickOrTreatChoice): void {
    if (typeof to !== 'string' || to === '' || !isTrickOrTreatChoice(choice)) return;
    this.sendQuick(TRICK_OR_TREAT_MESSAGE, { to, choice });
  }

  /** Sends a World reaction (Req 47.3); an icon outside the six is dropped. */
  sendReaction(icon: ReactionIcon): void {
    if (!isReactionIcon(icon)) return;
    this.sendQuick(REACTION_MESSAGE, { icon });
  }

  /**
   * Sends one quick-interaction message. Without a room the sender gets an `action:denied`
   * with the not-connected text, as admin messages do.
   */
  private sendQuick(type: string, payload: unknown): void {
    if (this.stopped) return;
    const room = this.room;
    if (room === null) {
      this.options.bus.emit('action:denied', {
        action: type,
        reason: 'invalid',
        message: ADMIN_NOT_CONNECTED_MESSAGE,
      });
      return;
    }
    room.send(type, payload);
  }

  /** Leaves the room and stops listening. Safe to call more than once. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    if (this.interval !== null) this.timers.clearInterval(this.interval);
    this.interval = null;
    const room = this.room;
    this.room = null;
    void room?.leave(true).catch(() => undefined);
  }

  /** Applies one decoded state: adds, updates, and removes Presences. */
  syncState(state: SpaceStateLike | null | undefined): void {
    if (this.stopped) return;
    const { bus, localUserId } = this.options;
    const baseline = this.baseline;
    this.baseline = false;
    const seen = new Set<string>();
    for (const update of readPresences(state)) {
      seen.add(update.userId);
      const result = applyPresenceUpdate(this.table, update);
      if (!result.applied) continue;
      this.table = result.table;
      const isLocal = update.userId === localUserId;
      if (result.added && (isLocal || !baseline)) this.spawnedAt.set(update.userId, this.now());
      const spawnedAt = this.spawnedAtOf(update.userId);
      if (isLocal) {
        const position = { ...update };
        if (this.prediction.authoritative === null) {
          this.prediction = startPrediction(position);
        } else {
          this.applyPrediction(onAuthoritativePatch(this.prediction, position));
        }
        bus.emit('presence:local', { presence: update, spawnedAt });
      } else {
        bus.emit('presence:remote', { presence: update, added: result.added, spawnedAt });
      }
    }
    for (const userId of [...this.table.keys()]) {
      if (seen.has(userId)) continue;
      this.table = removePresence(this.table, userId);
      this.spawnedAt.delete(userId);
      if (userId !== localUserId) bus.emit('presence:removed', { userId });
    }
  }

  /** Handles a `correction` message from the server. Malformed payloads are ignored. */
  handleCorrection(payload: unknown): void {
    const correction = parseCorrection(payload);
    if (correction === null || this.stopped) return;
    this.applyPrediction(onCorrection(this.prediction, correction));
  }

  /** Sends a predicted step as a movement request. */
  sendStep(to: { col: number; row: number }, at: number): void {
    const room = this.room;
    if (room === null || this.prediction.authoritative === null) return;
    this.prediction = predictStep(this.prediction, to, at);
    const request: MoveRequest = { col: to.col, row: to.row };
    room.send(MOVE_MESSAGE, request);
  }

  /**
   * Sends a look and name change (Req 3.5, 12.7). Nothing is drawn yet: the new look shows
   * when the World_Server's Presence patch carries it. Without a room the change cannot be
   * saved, which is reported as a rejection.
   */
  sendAvatar(name: string, avatarConfig: AvatarConfig): void {
    const room = this.room;
    if (room === null || this.stopped) {
      this.emitAvatarRejected({ field: 'connection', message: 'not connected' });
      return;
    }
    const request: AvatarChangeRequest = { name, avatarConfig: serializeAvatar(avatarConfig) };
    room.send(AVATAR_MESSAGE, request);
  }

  /**
   * Sends a Chat_Message (Req 19). Without a room it cannot be sent, which is reported as a
   * `chat:rejected` so the Chat_Panel keeps the typed text and shows the error (Req 19.11).
   */
  sendChat(request: ChatSendRequest): void {
    const room = this.room;
    if (room === null || this.stopped) {
      this.options.bus.emit('chat:rejected', {
        clientId: request.clientId ?? '',
        field: 'connection',
        message: CHAT_NOT_SENT_MESSAGE,
      });
      return;
    }
    room.send(CHAT_MESSAGE, request);
  }

  /**
   * Sends a Status change as a `status` message (Req 21.2). The new Status shows when the
   * World_Server's Presence patch carries it; without a room nothing is sent, and the
   * Status selector falls back to the server's value.
   */
  sendStatus(status: Status): void {
    const room = this.room;
    if (room === null || this.stopped) return;
    room.send(STATUS_MESSAGE, { status });
  }

  /**
   * Sends one `admin:*` message (Req 37 to 40). Without a room, the requester gets an
   * `action:denied` for that action so the panel does not wait for an answer that cannot come.
   */
  sendAdmin(type: string, payload: unknown): void {
    if (this.stopped || !ADMIN_SEND_TYPES.has(type)) return;
    const room = this.room;
    if (room === null) {
      this.options.bus.emit('action:denied', {
        action: type,
        reason: 'invalid',
        message: ADMIN_NOT_CONNECTED_MESSAGE,
      });
      return;
    }
    room.send(type, payload);
  }

  /** Handles a `session:ended` message. Malformed payloads are ignored. */
  handleSessionEnded(payload: unknown): void {
    const ended = parseSessionEnded(payload);
    if (ended === null || this.stopped) return;
    this.endSession(ended);
  }

  /**
   * The server ended this session (Req 38.6, 39.4): stop first, which leaves the room with a
   * consented leave so the SDK never reconnects, then tell the UI to close the World.
   */
  private endSession(ended: SessionEnded): void {
    this.stop();
    this.options.bus.emit('session:ended', ended);
  }

  /** Handles an `avatar:rejected` message: the previous look stays (Req 3.10). */
  handleAvatarRejected(payload: unknown): void {
    if (this.stopped) return;
    this.emitAvatarRejected(parseAvatarRejection(payload) ?? { field: 'avatar', message: '' });
  }

  private emitAvatarRejected(rejection: AvatarRejection): void {
    this.options.bus.emit('avatar:rejected', {
      field: rejection.field,
      message: LOOK_NOT_SAVED_MESSAGE,
      reason: rejection.message,
    });
  }

  /** Falls back to the authoritative Tile when a predicted step went unanswered. */
  checkPending(now: number): void {
    this.applyPrediction(checkPending(this.prediction, now));
  }

  /** Announces every current Presence again, for a World_Renderer that just started. */
  replay(): void {
    const { bus, localUserId } = this.options;
    for (const presence of this.table.values()) {
      const spawnedAt = this.spawnedAtOf(presence.userId);
      if (presence.userId === localUserId) bus.emit('presence:local', { presence, spawnedAt });
      else bus.emit('presence:remote', { presence, added: true, spawnedAt });
    }
  }

  private spawnedAtOf(userId: string): number | null {
    return this.spawnedAt.get(userId) ?? null;
  }

  private applyPrediction(result: PredictionResult): void {
    this.prediction = result.state;
    if (result.reconcile !== null) this.options.bus.emit('movement:reconcile', result.reconcile);
  }
}

function describe(error: unknown): string {
  return error instanceof Error && error.message !== '' ? error.message : 'could not connect';
}
