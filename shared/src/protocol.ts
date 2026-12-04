/**
 * Names and payload shapes of the SpaceRoom messages, shared so the Hollowmere_Client
 * and the World_Server cannot drift apart.
 */
import type { CardinalDirection } from './input';

/** Colyseus room name; clients join with the option `{ spaceId }`. */
export const SPACE_ROOM_NAME = 'space';

/** Client → server movement request: the Tile the Avatar steps onto. */
export const MOVE_MESSAGE = 'move';
/** Client → server Status change: `{ status }` with a shared `Status` value (Req 21.2). */
export const STATUS_MESSAGE = 'status';
/** Server → client authoritative-position correction, sent to the requester only. */
export const CORRECTION_MESSAGE = 'correction';
/**
 * Client → server look change while in the World: `AvatarChangeRequest` (Req 3.5, 12.7).
 * An accepted change shows in the requester's Presence (`avatarConfig`, `name`), which
 * the state patch broadcasts to every client in the Space.
 */
export const AVATAR_MESSAGE = 'avatar';
/** Server → client rejection of an `avatar` message, sent to the requester only (Req 3.10). */
export const AVATAR_REJECTED_MESSAGE = 'avatar:rejected';
/** What the Hollowmere_Client shows when a look change is rejected (Req 3.10). */
export const LOOK_NOT_SAVED_MESSAGE = 'Your look could not be saved.';

/**
 * Server → client LiveKit access token, sent once to the joining session after its
 * Presence is placed: `MediaToken`. The client connects to the LiveKit URL from its
 * build-time configuration with `autoSubscribe: false`; the Media_Service decides every
 * subscription (Req 13.6).
 */
export const MEDIA_TOKEN_MESSAGE = 'media:token';
/**
 * Server → client desired peer set: `MediaPeers`, the User ids the Media_Service wants
 * this User connected to (pairs from `computeSubscriptions`). Sent only when the set
 * changes, and again after a reconnection. The client retries a call only while the
 * peer is in the last set it received (Req 13.10, 13.11).
 */
export const MEDIA_PEERS_MESSAGE = 'media:peers';

/** Payload of a `media:token` message. */
export interface MediaToken {
  /** Signed LiveKit JWT for this User; identity is the User id. */
  token: string;
  /** LiveKit room name of the Space (one LiveKit room per Space). */
  room: string;
}

/** Payload of a `media:peers` message. */
export interface MediaPeers {
  /** Remote User ids, sorted ascending; empty when the User should hear nobody. */
  peers: string[];
}

/** Payload of a `move` message. */
export interface MoveRequest {
  col: number;
  row: number;
}

/** Payload of a `correction` message: the Avatar's authoritative Tile and Presence `seq`. */
export interface PositionCorrection {
  col: number;
  row: number;
  direction: CardinalDirection;
  seq: number;
}

/** Payload of an `avatar` message: the display name and the `serializeAvatar` JSON. */
export interface AvatarChangeRequest {
  name: string;
  avatarConfig: string;
}

/** Payload of an `avatar:rejected` message: the first failing field and why. */
export interface AvatarRejection {
  field: string;
  message: string;
}

/**
 * Client → server chat send: `ChatSendRequest` (Req 19). The Chat_Service routes Nearby
 * by the server's Presence, and stores Everyone and Direct_Message messages before it
 * delivers them (Req 19.5). Every recipient gets a `chat:message`; a refused send gets
 * a `chat:rejected` to the sender only, and nobody receives anything.
 */
export const CHAT_MESSAGE = 'chat';
/** Server → client delivery of one Chat_Message: `ChatDelivery`. */
export const CHAT_DELIVERY_MESSAGE = 'chat:message';
/** Server → client refusal of a `chat` send, sent to the sender only: `ChatRejection`. */
export const CHAT_REJECTED_MESSAGE = 'chat:rejected';

/** Chat Channels on the wire. `dm` is the Direct_Message Channel. */
export type ChatChannel = 'nearby' | 'everyone' | 'dm' | 'channel';
export const CHAT_CHANNELS: readonly ChatChannel[] = Object.freeze([
  'nearby',
  'everyone',
  'dm',
  'channel',
]);

/** Longest accepted `clientId`; a longer or non-string value is treated as absent. */
export const CHAT_CLIENT_ID_MAX_LENGTH = 64;

/** What the Chat_Panel shows when a Direct_Message recipient is refused (Req 19.10). */
export const CHAT_RECIPIENT_REJECTED_MESSAGE = 'This person cannot receive messages.';
/** What the Chat_Panel shows when an Everyone or Direct_Message could not be stored (Req 19.11). */
export const CHAT_NOT_SENT_MESSAGE = 'Your message was not sent. Please try again.';

/** Payload of a `chat` message. */
export interface ChatSendRequest {
  channel: ChatChannel;
  /** Sent exactly as typed: 1 to 2000 characters, not only whitespace (Req 19.6). */
  body: string;
  /** Required for `dm`: the recipient's User id. Ignored on other Channels. */
  recipientId?: string;
  /** Client-chosen id echoed in the sender's `chat:message` or `chat:rejected`. */
  clientId?: string;
  /** Topic_Channel id for `channel`; absent on `everyone` (the server maps it to `general`). */
  channelId?: string;
  /** Thread parent message id for a reply on `everyone` or `channel`. */
  parentId?: string;
  /** Ids of uploaded attachments to attach to the message. */
  attachmentIds?: string[];
}

/** Payload of a `chat:message` message, also the item shape of the history endpoint. */
export interface ChatDelivery {
  id: string;
  channel: ChatChannel;
  senderId: string;
  /** Sender's display name; '' when the sender has none. */
  senderName: string;
  /** Sender's serialized Avatar_Config JSON; '' when the sender has none. */
  senderAvatarConfig: string;
  /** Recipient User id for `dm`; '' on Nearby and Everyone. */
  recipientId: string;
  body: string;
  /** Epoch milliseconds. */
  createdAt: number;
  /** Only on the sender's own copy of a live delivery: the `clientId` of its send. */
  clientId?: string;
  channelId?: string;
  parentId?: string;
  replyCount?: number;
  reactions?: { icon: ReactionIcon; userIds: string[] }[];
  attachments?: AttachmentInfo[];
}

/** Payload of a `chat:rejected` message. */
export interface ChatRejection {
  /** The send's `clientId`, or '' when it had none. */
  clientId: string;
  /** `body`, `channel`, `recipientId`, `attachmentIds`, `rate`, or `storage`. */
  field: string;
  message: string;
}

/** Messages per history response (Req 19.8). */
export const CHAT_HISTORY_LIMIT = 50;

/** Response body of `GET /api/spaces/:spaceId/chat`: oldest first (Req 19.8, 20.3). */
export interface ChatHistoryResponse {
  messages: ChatDelivery[];
}

/**
 * Whiteboard sync (Req 25), one Yjs doc per Chalkboard id. Updates are Yjs v1 binary
 * updates sent as msgpack binary (`Uint8Array`). State vectors are plain objects
 * (`WhiteboardStateVector`: Yjs client id → next clock) so `shared` needs no Yjs.
 *
 * - `wb:open` (client → server): start viewing a Chalkboard; `stateVector` is the client's
 *   encoded Yjs state vector, sent again after a reconnect so only missing data comes back.
 * - `wb:sync` (server → client): the doc state the opener is missing, plus the server's
 *   state vector (which also confirms any pending updates it covers).
 * - `wb:update` (both ways): one Yjs update. From a client it carries an `updateId`; the
 *   server relays it to the other viewers of that Chalkboard without the id.
 * - `wb:ack` (server → originator): the post-merge state vector after a `wb:update`.
 * - `wb:rejected` (server → originator): an update that was refused (malformed, too large,
 *   unknown Chalkboard, or an invalid text item); nothing changed on the server.
 * - `wb:close` (client → server): stop viewing; the doc stays for the room's lifetime.
 */
export const WB_OPEN_MESSAGE = 'wb:open';
export const WB_SYNC_MESSAGE = 'wb:sync';
export const WB_UPDATE_MESSAGE = 'wb:update';
export const WB_ACK_MESSAGE = 'wb:ack';
export const WB_REJECTED_MESSAGE = 'wb:rejected';
export const WB_CLOSE_MESSAGE = 'wb:close';

/** Largest accepted single Whiteboard update, in bytes. */
export const WB_MAX_UPDATE_BYTES = 64 * 1024;
/** Largest Whiteboard doc the server keeps per Chalkboard, in encoded bytes. */
export const WB_MAX_DOC_BYTES = 2 * 1024 * 1024;
/** Longest accepted `updateId`. */
export const WB_UPDATE_ID_MAX_LENGTH = 64;

/** Payload of a `wb:open` message. */
export interface WbOpenRequest {
  chalkboardId: string;
  /** `Y.encodeStateVector(doc)` of the client's replica; omitted means "send everything". */
  stateVector?: Uint8Array;
}

/** Payload of a `wb:sync` message. */
export interface WbSync {
  chalkboardId: string;
  update: Uint8Array;
  stateVector: Record<string, number>;
}

/** Payload of a client `wb:update` message. */
export interface WbUpdateRequest {
  chalkboardId: string;
  update: Uint8Array;
  updateId: string;
}

/** Payload of a relayed `wb:update` message (server → other viewers). */
export interface WbRelayedUpdate {
  chalkboardId: string;
  update: Uint8Array;
}

/** Payload of a `wb:ack` message. */
export interface WbAck {
  chalkboardId: string;
  updateId: string;
  stateVector: Record<string, number>;
}

/** Payload of a `wb:rejected` message. */
export interface WbRejection {
  chalkboardId: string;
  updateId: string;
  /** `chalkboardId`, `update`, `size`, or `text`. */
  field: string;
  message: string;
}

/** Payload of a `wb:close` message. */
export interface WbCloseRequest {
  chalkboardId: string;
}

/* ------------------------------------------------------------------------------------
 * Phase-1 additions (Requirements 35-56): roles, desks, quick interactions, channels,
 * threads, reactions, and attachments. Absent optional fields keep their P0 meaning.
 * ---------------------------------------------------------------------------------- */

/** Roles on the wire, ranked Owner, Admin, Member, Guest. */
export type ProtocolRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';

/** The six pixel reactions, shared by Avatar reactions and stored-message reactions. */
export type ReactionIcon = 'heart' | 'thumbs-up' | 'laugh' | 'clap' | 'party' | 'ghost';

/** S→C, target session: `{ role }`, sent after join and after every Role change. */
export const ROLE_MESSAGE = 'role';
/** S→C, requester: `ActionDenied`. */
export const ACTION_DENIED_MESSAGE = 'action:denied';
/** S→C, then the connection closes: `SessionEnded`. */
export const SESSION_ENDED_MESSAGE = 'session:ended';
/** Close code sent after `session:ended` with reason `kicked`. */
export const KICKED_CLOSE_CODE = 4001;
/** Close code sent after `session:ended` with reason `banned`. */
export const BANNED_CLOSE_CODE = 4002;
/** S→C, `members.view` sessions only: `{}`; the panel refetches `GET /members`. */
export const MEMBERS_CHANGED_MESSAGE = 'members:changed';
/** S→C, all: `{ name }`. */
export const SPACE_RENAMED_MESSAGE = 'space:renamed';

/** C→S: `AdminRoleRequest`. */
export const ADMIN_ROLE_MESSAGE = 'admin:role';
/** C→S: `AdminUserRequest`. */
export const ADMIN_KICK_MESSAGE = 'admin:kick';
/** C→S: `AdminUserRequest`. */
export const ADMIN_BAN_MESSAGE = 'admin:ban';
/** C→S: `AdminUserRequest`. */
export const ADMIN_UNBAN_MESSAGE = 'admin:unban';
/** C→S: `{ name }`. */
export const ADMIN_RENAME_MESSAGE = 'admin:rename';
/** C→S: `{}`. */
export const ADMIN_ROTATE_INVITE_MESSAGE = 'admin:rotate-invite';
/** S→C, requester: `AdminResult`. */
export const ADMIN_RESULT_MESSAGE = 'admin:result';

/** C→S: `{ deskId }`; claims, or moves the existing claim. */
export const DESK_CLAIM_MESSAGE = 'desk:claim';
/** C→S: `{}`. */
export const DESK_RELEASE_MESSAGE = 'desk:release';
/** C→S: `{ deskId, userId }`. */
export const ADMIN_DESK_ASSIGN_MESSAGE = 'admin:desk-assign';
/** C→S: `{ deskId }`. */
export const ADMIN_DESK_CLEAR_MESSAGE = 'admin:desk-clear';

/** C→S: `{ targetId }`. */
export const WAVE_MESSAGE = 'wave';
/** S→C, target: `WaveReceived`. */
export const WAVE_RECEIVED_MESSAGE = 'wave:received';
/** S→C, sender, target, and nearby recipients: `WaveShown`. */
export const WAVE_SHOWN_MESSAGE = 'wave:shown';

/** C→S: `{ areaId }` (the Area name, as in `inPrivateAreaId`). */
export const KNOCK_MESSAGE = 'knock';
/** S→C, Users inside the area who are not Do Not Disturb: `KnockHeard`. */
export const KNOCK_HEARD_MESSAGE = 'knock:heard';
/** S→C, knocker: `KnockResult`. */
export const KNOCK_RESULT_MESSAGE = 'knock:result';

/** C→S: `{ targetId }`. */
export const RING_MESSAGE = 'ring';
/** S→C, target: `RingReceived`. */
export const RING_RECEIVED_MESSAGE = 'ring:received';

/** C→S: `TrickOrTreatRequest`, from a User inside a knocked Private_Area (Req 59.6). */
export const TRICK_OR_TREAT_MESSAGE = 'trickortreat';
/** S→C, target (the knocker): `TrickOrTreatReceived` (Req 59.7). */
export const TRICK_OR_TREAT_RECEIVED_MESSAGE = 'trickortreat:received';
/** The two answers to a Knock (Req 59.6). */
export const TRICK_OR_TREAT_CHOICES = ['treat', 'trick'] as const;
export type TrickOrTreatChoice = (typeof TRICK_OR_TREAT_CHOICES)[number];

/** C→S: `{ icon }`. */
export const REACTION_MESSAGE = 'reaction';
/** S→C, sender and nearby recipients: `ReactionShown`. */
export const REACTION_SHOWN_MESSAGE = 'reaction:shown';

/** C→S: `{ name }`. */
export const CHANNEL_CREATE_MESSAGE = 'channel:create';
/** C→S: `{ channelId }`. */
export const CHANNEL_JOIN_MESSAGE = 'channel:join';
/** C→S: `{ channelId }`. */
export const CHANNEL_LEAVE_MESSAGE = 'channel:leave';
/** C→S: `{ channelId }`. */
export const CHANNEL_ARCHIVE_MESSAGE = 'channel:archive';
/** S→C, all: `ChannelChanged`. */
export const CHANNEL_CHANGED_MESSAGE = 'channel:changed';

/** C→S: `ChatReactRequest`. */
export const CHAT_REACT_MESSAGE = 'chat:react';
/** S→C, message audience: `ChatReactions`. */
export const CHAT_REACTIONS_MESSAGE = 'chat:reactions';
/** S→C, parent's audience: `ChatThreadUpdate`. */
export const CHAT_THREAD_MESSAGE = 'chat:thread';
/** C→S: `{ messageId }`. */
export const CHAT_DELETE_MESSAGE = 'chat:delete';
/** S→C, message audience: `ChatDeleted`. */
export const CHAT_DELETED_MESSAGE = 'chat:deleted';

/** Payload of an `action:denied` message. */
export interface ActionDenied {
  action: string;
  reason: 'forbidden' | 'invalid' | 'conflict' | 'not_found' | 'rate' | 'dnd';
  field?: string;
  message: string;
  retryAfterMs?: number;
}

/** Payload of a `role` message. */
export interface RoleUpdate {
  role: ProtocolRole;
}

/** Payload of a `session:ended` message. */
export interface SessionEnded {
  reason: 'kicked' | 'banned';
  message: string;
}

/** Payload of an `admin:role` message. */
export interface AdminRoleRequest {
  userId: string;
  role: 'ADMIN' | 'MEMBER' | 'GUEST';
}

/** Payload of `admin:kick`, `admin:ban`, and `admin:unban`. */
export interface AdminUserRequest {
  userId: string;
}

/** Payload of an `admin:result` message; the only place a fresh invite link is sent. */
export interface AdminResult {
  action: string;
  ok: true;
  inviteLink?: string;
}

/** Payload of a `wave:received` message. */
export interface WaveReceived {
  fromId: string;
  fromName: string;
}

/** Payload of a `wave:shown` message. */
export interface WaveShown {
  userId: string;
  at: number;
}

/** Payload of a `knock:heard` message. */
export interface KnockHeard {
  userId: string;
  name: string;
  areaId: string;
  at: number;
}

/** Payload of a `knock:result` message. */
export interface KnockResult {
  areaId: string;
  delivered: number;
}

/** Payload of a `trickortreat` message: `to` is the knocker's User id. */
export interface TrickOrTreatRequest {
  to: string;
  choice: TrickOrTreatChoice;
}

/** Payload of a `trickortreat:received` message. */
export interface TrickOrTreatReceived {
  fromName: string;
  choice: TrickOrTreatChoice;
}

/** Payload of a `ring:received` message. */
export interface RingReceived {
  fromId: string;
  fromName: string;
  areaName: string;
}

/** Payload of a `reaction` message. */
export interface ReactionRequest {
  icon: ReactionIcon;
}

/** Payload of a `reaction:shown` message. */
export interface ReactionShown {
  id: string;
  userId: string;
  icon: ReactionIcon;
  at: number;
}

/** A Topic_Channel (or the default `general` channel). */
export interface ChannelInfo {
  id: string;
  name: string;
  isDefault: boolean;
  archived: boolean;
  /** Epoch milliseconds. */
  createdAt: number;
}

/** Payload of a `channel:changed` message; `joined` is set on the answer to join and leave. */
export interface ChannelChanged {
  channel: ChannelInfo;
  joined?: boolean;
}

/** Payload of a `chat:react` message. */
export interface ChatReactRequest {
  messageId: string;
  icon: ReactionIcon;
  on: boolean;
}

/** Payload of a `chat:reactions` message. */
export interface ChatReactions {
  messageId: string;
  reactions: { icon: ReactionIcon; userIds: string[] }[];
}

/** Payload of a `chat:thread` message. */
export interface ChatThreadUpdate {
  parentId: string;
  replyCount: number;
}

/** Payload of a `chat:delete` message. */
export interface ChatDeleteRequest {
  messageId: string;
}

/** Payload of a `chat:deleted` message. */
export interface ChatDeleted {
  messageId: string;
  parentId: string;
}

/** An uploaded file attached to a chat message. */
export interface AttachmentInfo {
  id: string;
  name: string;
  size: number;
  contentType: string;
}

/** One row of `GET /api/spaces/:spaceId/members`. */
export interface MemberListItem {
  userId: string;
  displayName: string | null;
  role: ProtocolRole;
  banned: boolean;
  online: boolean;
  deskId: string | null;
}
