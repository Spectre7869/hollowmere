/**
 * One open Whiteboard on this client: the Yjs replica (`WhiteboardDoc`), the pending-update
 * rules (`WhiteboardSyncState`), and the `wb:*` messages, which travel over the bus through
 * the SpaceConnection (`wb:send` out, `wb:message` in). No Phaser, React, or DOM.
 *
 * - `start` sends `wb:open` with the replica's state vector; the `wb:sync` reply fills the
 *   board (Req 25.1). Messages for any other Chalkboard are ignored.
 * - Each local edit becomes one `wb:update` with a fresh `updateId`, kept pending until a
 *   server state vector covers it.
 * - `net:connection` drives the connection state: on `connected` after a drop, the client
 *   opens again (so it gets what it missed) and resends every pending update (Req 25.9).
 * - A 250 ms interval runs the 5 s resend timer and the stall check (Req 25.12).
 * - Media is never touched, so calls stay as they are (Req 25.6).
 */
import {
  WB_ACK_MESSAGE,
  WB_CLOSE_MESSAGE,
  WB_OPEN_MESSAGE,
  WB_REJECTED_MESSAGE,
  WB_SYNC_MESSAGE,
  WB_UPDATE_MESSAGE,
  type WbOpenRequest,
  type WbUpdateRequest,
  type WhiteboardStateVector,
} from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';
import { WhiteboardDoc } from './whiteboard-doc';
import { WhiteboardSyncState, type Outgoing } from './whiteboard-sync';

/** How often the resend timer and stall check run. */
export const WB_TICK_MS = 250;
/** Shown when the server refused one of this User's changes. */
export const WB_CHANGE_REFUSED_MESSAGE = 'One of your changes could not be shared.';

export interface IntervalTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

const DEFAULT_TIMERS: IntervalTimers = {
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

export interface WhiteboardView {
  /** The not-syncing indicator shows (Req 25.8–25.12). */
  notSyncing: boolean;
  /** A refusal notice, or null. */
  notice: string | null;
}

export interface WhiteboardClientOptions {
  chalkboardId: string;
  bus: EventBus<ClientEvents>;
  /** Whether the SpaceRoom connection is up when the board opens. */
  connected: boolean;
  /** Clock in ms; defaults to `Date.now` (fake timers move it). */
  now?: () => number;
  timers?: IntervalTimers;
  newUpdateId?: () => string;
  doc?: WhiteboardDoc;
}

function bytesOf(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

/** A plain state vector object with numeric clocks, or null. */
export function parseStateVector(value: unknown): WhiteboardStateVector | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, number> = {};
  for (const [key, clock] of Object.entries(value as Record<string, unknown>)) {
    if (typeof clock !== 'number' || !Number.isSafeInteger(clock) || clock < 0) return null;
    out[key] = clock;
  }
  return out;
}

let updateCounter = 0;
function defaultUpdateId(): string {
  updateCounter += 1;
  const random = Math.floor(Math.random() * 0x100000000).toString(36);
  return `${Date.now().toString(36)}-${random}-${updateCounter.toString(36)}`;
}

export class WhiteboardClient {
  readonly board: WhiteboardDoc;
  private readonly sync: WhiteboardSyncState;
  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly listeners = new Set<() => void>();
  private view: WhiteboardView;
  private notice: string | null = null;
  private interval: unknown = null;
  private started = false;
  private stopped = false;
  private readonly now: () => number;
  private readonly timers: IntervalTimers;
  private readonly newUpdateId: () => string;

  constructor(private readonly options: WhiteboardClientOptions) {
    this.board = options.doc ?? new WhiteboardDoc();
    this.sync = new WhiteboardSyncState(options.connected);
    this.now = options.now ?? Date.now;
    this.timers = options.timers ?? DEFAULT_TIMERS;
    this.newUpdateId = options.newUpdateId ?? defaultUpdateId;
    this.view = { notSyncing: this.sync.notSyncing, notice: null };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const { bus } = this.options;
    this.unsubscribers.push(
      this.board.onLocalUpdate(({ update, coverage }) => {
        const updateId = this.newUpdateId();
        this.send(this.sync.local({ updateId, ...coverage }, update, this.now()));
        this.refresh();
      }),
      bus.on('wb:message', ({ type, payload }) => this.receive(type, payload)),
      bus.on('net:connection', ({ state }) => this.setConnected(state === 'connected')),
    );
    this.interval = this.timers.setInterval(() => this.tick(), WB_TICK_MS);
    if (this.sync.isConnected) this.open();
  }

  /** Sends `wb:close` when connected and releases the replica. Safe to call more than once. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const off of this.unsubscribers.splice(0)) off();
    if (this.interval !== null) this.timers.clearInterval(this.interval);
    this.interval = null;
    if (this.started && this.sync.isConnected) {
      this.options.bus.emit('wb:send', {
        type: WB_CLOSE_MESSAGE,
        payload: { chalkboardId: this.options.chalkboardId },
      });
    }
    this.listeners.clear();
    this.board.destroy();
  }

  getView = (): WhiteboardView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Pending `updateId`s, oldest first. */
  pendingIds(): string[] {
    return this.sync.pendingIds();
  }

  setConnected(connected: boolean): void {
    if (this.stopped || connected === this.sync.isConnected) return;
    const resend = this.sync.connection(connected, this.now());
    // Open again first, so the server knows this viewer and sends what it missed.
    if (connected) this.open();
    this.send(resend);
    this.refresh();
  }

  /** Runs the resend timer and stall check (normally from the interval). */
  tick(): void {
    if (this.stopped) return;
    this.send(this.sync.tick(this.now()));
    this.refresh();
  }

  /** Clears the refusal notice. */
  dismissNotice(): void {
    this.notice = null;
    this.refresh();
  }

  /** Handles one `wb:*` message from the server. */
  receive(type: string, payload: unknown): void {
    if (this.stopped || payload === null || typeof payload !== 'object') return;
    const p = payload as Record<string, unknown>;
    if (p['chalkboardId'] !== this.options.chalkboardId) return;
    switch (type) {
      case WB_SYNC_MESSAGE: {
        const update = bytesOf(p['update']);
        const sv = parseStateVector(p['stateVector']);
        if (update !== null) this.board.applyRemote(update);
        if (sv !== null) this.sync.confirm(sv);
        break;
      }
      case WB_UPDATE_MESSAGE: {
        const update = bytesOf(p['update']);
        if (update !== null) this.board.applyRemote(update);
        break;
      }
      case WB_ACK_MESSAGE: {
        const sv = parseStateVector(p['stateVector']);
        if (sv !== null) this.sync.confirm(sv);
        break;
      }
      case WB_REJECTED_MESSAGE: {
        const updateId = p['updateId'];
        if (typeof updateId === 'string' && this.sync.reject(updateId)) {
          this.notice = WB_CHANGE_REFUSED_MESSAGE;
        }
        break;
      }
      default:
        return;
    }
    this.refresh();
  }

  private open(): void {
    const payload: WbOpenRequest = {
      chalkboardId: this.options.chalkboardId,
      stateVector: this.board.stateVector(),
    };
    this.options.bus.emit('wb:send', { type: WB_OPEN_MESSAGE, payload });
  }

  private send(outgoing: Outgoing[]): void {
    for (const { updateId, update } of outgoing) {
      const payload: WbUpdateRequest = {
        chalkboardId: this.options.chalkboardId,
        update,
        updateId,
      };
      this.options.bus.emit('wb:send', { type: WB_UPDATE_MESSAGE, payload });
    }
  }

  private refresh(): void {
    const next: WhiteboardView = { notSyncing: this.sync.notSyncing, notice: this.notice };
    if (next.notSyncing === this.view.notSyncing && next.notice === this.view.notice) return;
    this.view = next;
    for (const listener of [...this.listeners]) listener();
  }
}
