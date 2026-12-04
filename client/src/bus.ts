/**
 * Typed client event bus: the only coupling between React (UI) and Phaser (World_Renderer).
 * React and Phaser never import each other; they emit and subscribe to events declared in
 * `ClientEvents`. Later tasks add their events to that map.
 */
import type { AvatarConfig, CardinalDirection, MapObjectType, Tile } from '@hollowmere/shared';
import type { ChatDelivery, ChatRejection, ChatSendRequest } from '@hollowmere/shared';
import type { Status } from '@hollowmere/shared';
import type { PresenceUpdate } from './net/presence';
import type { WbCloseRequest, WbOpenRequest, WbUpdateRequest } from '@hollowmere/shared';
import type { ActionDenied, AdminResult, SessionEnded, SpaceRole } from '@hollowmere/shared';
import type {
  KnockHeard,
  KnockResult,
  ReactionIcon,
  TrickOrTreatChoice,
  TrickOrTreatReceived,
  ReactionShown,
  RingReceived,
  WaveReceived,
  WaveShown,
} from '@hollowmere/shared';

/** Payloads for every client event, keyed by event name. */
export interface ClientEvents {
  /** The World_Renderer has booted and its first scene is running. */
  'world:ready': { width: number; height: number };
  /** An asset failed to load or was refused by the allowlist. */
  'asset:error': { kind: string; path: string; message: string };
  /**
   * The local Avatar started a Tile step (client prediction). The SpaceConnection sends it
   * to the World_Server as a movement request. Tiles are `{ col, row }`; `at` is in ms.
   */
  'movement:step': { from: Tile; to: Tile; direction: CardinalDirection; at: number };
  /**
   * The World_Server's authoritative Tile differs from the local prediction, or a movement
   * request was rejected: snap the local Avatar there and cancel any route (Req 9.8, 10.8).
   */
  'movement:reconcile': { tile: Tile; direction: CardinalDirection };
  /**
   * The local User's Presence. The first one is where the World_Server placed it on joining
   * (the spawn or saved Tile): the local Avatar starts there, never on a client-chosen
   * Tile. Later ones carry name and Status changes; position changes arrive as
   * `movement:reconcile`. `spawnedAt` is when the Presence entered the World (see below).
   */
  'presence:local': { presence: PresenceUpdate; spawnedAt: number | null };
  /**
   * A remote User's Presence was added (`added`, drawn without interpolation) or changed.
   * `spawnedAt` is when this client saw the Presence enter the World (performance.now ms),
   * or null when it was already in the Space when this client joined or reconnected; a
   * Presence kept through a reconnect is never added again (Req 5.7, 11.7).
   */
  'presence:remote': { presence: PresenceUpdate; added: boolean; spawnedAt: number | null };
  /** A remote User's Presence was removed from the Space. */
  'presence:removed': { userId: string };
  /**
   * The local User saved a changed look or name while in the World (Req 3.5, 12.7). The
   * SpaceConnection sends it to the World_Server; the new look shows once the server's
   * Presence patch carries it.
   */
  'avatar:change': { name: string; avatarConfig: AvatarConfig };
  /**
   * The World_Server rejected a look change, or it could not be sent (Req 3.10). `message` is
   * the text to show ("look could not be saved"); `reason` is the server's detail, if any.
   */
  'avatar:rejected': { field: string; message: string; reason: string };
  /** SpaceRoom connection state; `message` explains a failed or closed connection. */
  'net:connection': { state: ConnectionState; message?: string };
  /**
   * The World_Server's LiveKit token for this User (`media:token`). Never sent when the
   * server runs with `HOLLOWMERE_MEDIA=off`.
   */
  'media:token': { token: string; room: string };
  /**
   * The Media_Service's desired peer set for this User (`media:peers`): the remote User
   * ids this User should be in a call with. Retries run only for these (Req 13.10, 13.11).
   */
  'media:peers': { peers: readonly string[] };
  /** A client media message for the World notice: permission, device, or call problems. */
  'media:notice': { message: string };
  /**
   * The Active_Speakers changed (Req 17): the local User (while its mic is on) and the
   * connected call peers whose level meets the Active_Speaker condition, sorted by User id.
   * The World_Renderer draws a candle flame above each of these Avatars.
   */
  'media:speaking': { userIds: readonly string[] };
  /**
   * The User pressed X (or tapped the "Press X" hint) by an Interactive_Object (Req 23.3).
   * The object's panel (Link_Panel or Whiteboard) opens for it. At most one panel is open:
   * the Interaction_System sends no second `interact:open` until `interact:close`.
   */
  'interact:open': {
    objectId: string;
    type: MapObjectType;
    properties: Readonly<Record<string, string>>;
  };
  /**
   * The open object panel closes: emitted by the Interaction_System on Escape, or by the
   * panel's close control. Panels unmount; the World takes keyboard focus back (Req 23.5).
   */
  'interact:close': { objectId: string };
  /** The Chat_Panel sends a Chat_Message; the SpaceConnection sends it as a `chat` message. */
  'chat:send': ChatSendRequest;
  /** A Chat_Message delivered by the Chat_Service (`chat:message`, Req 19.1–19.4). */
  'chat:message': ChatDelivery;
  /** A refused send (`chat:rejected`), or one that could not be sent at all (Req 19.6, 19.10, 19.11). */
  'chat:rejected': ChatRejection;
  /**
   * The open Whiteboard sends a `wb:open`, `wb:update`, or `wb:close` message (Req 25); the
   * SpaceConnection sends it on the SpaceRoom while connected and drops it otherwise.
   */
  'wb:send': {
    type: 'wb:open' | 'wb:update' | 'wb:close';
    payload: WbOpenRequest | WbUpdateRequest | WbCloseRequest;
  };
  /** A `wb:sync`, `wb:update`, `wb:ack`, or `wb:rejected` message from the World_Server, unparsed. */
  'wb:message': { type: string; payload: unknown };
  /** The User chose Locate on a listed User (People_Panel); replaces any Ghost_Path (Req 22.4). */
  'locate:start': { userId: string };
  /** The User cancelled Locate from the UI; Escape in the World does the same (Req 22.6). */
  'locate:stop': Record<string, never>;
  /** The Ghost_Path appeared or was removed; `userId` is the located User, or null when none. */
  'locate:state': { userId: string | null };
  /** The User chose Follow on a listed User (People_Panel) (Req 22.8). */
  'follow:start': { userId: string };
  /** The User chose Stop following; Escape or a movement key in the World does the same (Req 22.10). */
  'follow:stop': Record<string, never>;
  /** Follow started or ended; `userId` is the followed User, or null when none. */
  'follow:state': { userId: string | null };
  /**
   * Follow ended because the followed User `name` is in the Private_Area `areaId`, and the
   * local Avatar is walking to its door (Req 58.10). The chat center shows a Knock letter.
   */
  'follow:door': { name: string; areaId: string };
  /** A message for the World notice (Req 22.7). */
  'world:notice': { message: string };
  /** The local User picked a Status in the Status selector; sent as a `status` message (Req 21.2). */
  'status:set': { status: Status };
  /** The server sent the local User's Role (`role`), after joining and after each change (Req 35.10). */
  'role:changed': { role: SpaceRole };
  /** The server denied a request (`action:denied`); `message` is shown as it arrived (Req 35.4). */
  'action:denied': ActionDenied;
  /** The server ended this session (`session:ended`): kicked or banned (Req 38.6, 39.4). */
  'session:ended': SessionEnded;
  /** The Space was renamed (`space:renamed`). */
  'space:renamed': { name: string };
  /** The member list changed (`members:changed`); the Members panel refetches. */
  'members:changed': Record<string, never>;
  /**
   * The Members panel (or settings block) asks the SpaceConnection to send one `admin:*`
   * message (Req 37 to 40). Only the listed admin message types are sent; the server checks
   * the actor's Role regardless of what the panel showed.
   */
  'admin:send': { type: AdminSendType; payload: unknown };
  /** The server accepted an admin action (`admin:result`, to the requester only). */
  'admin:result': AdminResult;
  /** The UI asks to Wave at a User (Req 44.1); the SpaceConnection sends a `wave` message. */
  'wave:send': { targetId: string };
  /** The UI asks to Knock on a Private_Area, named as in `inPrivateAreaId` (Req 45.2). */
  'knock:send': { areaId: string };
  /** The UI asks to Ring a User (Req 46.1); the SpaceConnection sends a `ring` message. */
  'ring:send': { targetId: string };
  /** The UI sends a World reaction (Req 47.3); the SpaceConnection sends a `reaction` message. */
  'reaction:send': { icon: ReactionIcon };
  /** Another User waved at the local User (`wave:received`, Req 44.1). */
  'wave:received': WaveReceived;
  /** A Wave to draw over the sender's Avatar (`wave:shown`, Req 44.2). */
  'wave:shown': WaveShown;
  /** Someone knocks on the Private_Area the local User is in (`knock:heard`, Req 45.3). */
  'knock:heard': KnockHeard;
  /** The local User's Knock was delivered to `delivered` Users (`knock:result`, Req 45.4). */
  'knock:result': KnockResult;
  /** Another User rings the local User (`ring:received`, Req 46.2). */
  'ring:received': RingReceived;
  /** A World reaction to float over an Avatar (`reaction:shown`, Req 47.3). */
  'reaction:shown': ReactionShown;
  /**
   * The User pressed "Go" on a Ring_Letter (Req 46.6): walk to the ringer `userId`. The
   * letter is already dismissed; the Movement_Controller routes the walk.
   */
  'ring:go': { userId: string };
  /**
   * The on-screen Joystick pressed (`pressed: true`) or released an arrow key (Req 57.3,
   * 57.4). The World_Renderer passes it to `MovementController.keyDown` or `keyUp`, exactly
   * as for the keyboard.
   */
  'movement:key': { key: JoystickKey; pressed: boolean };
  /** A User inside a knocked room answers the knocker `to` (Req 59.6). */
  'trickortreat:send': { to: string; choice: TrickOrTreatChoice };
  /** The local User's Knock was answered with a treat or a trick (Req 59.7, 59.8). */
  'trickortreat:received': TrickOrTreatReceived;
  /** Play the dissolve-into-mist effect on the local Avatar, which then reappears (Req 59.8). */
  'avatar:mist': Record<string, never>;
  /** The postcard button asks the World_Renderer for a snapshot of the canvas (Req 59.5). */
  'postcard:capture': Record<string, never>;
  /** The World_Renderer's snapshot of the World canvas on screen (Req 59.5). */
  'postcard:captured': { image: HTMLImageElement };
}

/** The arrow keys the on-screen Joystick holds (Req 57.3). */
export type JoystickKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/** The admin message types the SpaceConnection sends on `admin:send`. */
export type AdminSendType =
  | 'admin:role'
  | 'admin:kick'
  | 'admin:ban'
  | 'admin:unban'
  | 'admin:rename'
  | 'admin:rotate-invite';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export type Handler<P> = (payload: P) => void;
export type Unsubscribe = () => void;

export interface EventBus<E> {
  emit<K extends keyof E>(type: K, payload: E[K]): void;
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe;
  once<K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe;
  off<K extends keyof E>(type: K, handler: Handler<E[K]>): void;
  /** Number of handlers subscribed to `type`. */
  listenerCount(type: keyof E): number;
  /** Removes every handler, for example when the game is torn down. */
  clear(): void;
}

export interface EventBusOptions {
  /** Called when a handler throws; the remaining handlers still run. Defaults to console.error. */
  onHandlerError?: (error: unknown, type: PropertyKey) => void;
}

export function createEventBus<E>(options: EventBusOptions = {}): EventBus<E> {
  const handlers = new Map<keyof E, Set<Handler<never>>>();
  const onHandlerError =
    options.onHandlerError ??
    ((error, type) => console.error(`Event handler for "${String(type)}" failed`, error));

  const off = <K extends keyof E>(type: K, handler: Handler<E[K]>): void => {
    const set = handlers.get(type);
    if (!set) return;
    set.delete(handler as Handler<never>);
    if (set.size === 0) handlers.delete(type);
  };

  const on = <K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe => {
    let set = handlers.get(type);
    if (!set) {
      set = new Set();
      handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => off(type, handler);
  };

  return {
    on,
    off,
    once(type, handler) {
      const wrapper: Handler<E[typeof type]> = (payload) => {
        unsubscribe();
        handler(payload);
      };
      const unsubscribe = on(type, wrapper);
      return unsubscribe;
    },
    emit(type, payload) {
      const set = handlers.get(type);
      if (!set) return;
      // Snapshot so handlers may subscribe or unsubscribe during dispatch.
      for (const handler of [...set] as Handler<E[typeof type]>[]) {
        try {
          handler(payload);
        } catch (error) {
          onHandlerError(error, type as PropertyKey);
        }
      }
    },
    listenerCount(type) {
      return handlers.get(type)?.size ?? 0;
    },
    clear() {
      handlers.clear();
    },
  };
}

/** The application-wide bus shared by React and Phaser. */
export const bus: EventBus<ClientEvents> = createEventBus<ClientEvents>();
