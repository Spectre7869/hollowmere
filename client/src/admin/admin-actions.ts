/**
 * Typed senders for the `admin:*` messages (Req 37 to 39). Each sender puts one
 * `admin:send` on the bus, which the SpaceConnection sends on the room, and resolves with
 * the server's answer for the same action: `admin:result` is a success, `action:denied`
 * a failure that carries the server's message. If neither arrives in time, the request
 * fails with a "no answer" message. Answers for one action are matched in the order the
 * requests were sent. The server stays the authority: it checks the stored Role on every
 * request, whatever the panel offered.
 */
import {
  ADMIN_BAN_MESSAGE,
  ADMIN_KICK_MESSAGE,
  ADMIN_RENAME_MESSAGE,
  ADMIN_ROLE_MESSAGE,
  ADMIN_ROTATE_INVITE_MESSAGE,
  ADMIN_UNBAN_MESSAGE,
  err,
  ok,
  type AdminResult,
  type Result,
} from '@hollowmere/shared';
import type { AdminSendType, ClientEvents, EventBus, Unsubscribe } from '../bus';

/** The Roles an actor can assign (the Owner Role is never assignable, Req 37.5). */
export type AssignableRole = 'ADMIN' | 'MEMBER' | 'GUEST';

/** How long a request waits for the server's answer. */
export const ADMIN_ANSWER_TIMEOUT_MS = 10_000;

export const ADMIN_NO_ANSWER_MESSAGE = 'The server did not answer. Try again.';

export interface AdminTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const DEFAULT_TIMERS: AdminTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface AdminActionsOptions {
  timeoutMs?: number;
  timers?: AdminTimers;
}

interface Pending {
  settle(result: Result<AdminResult>): void;
}

export class AdminActions {
  private readonly pending = new Map<string, Pending[]>();
  private readonly timeoutMs: number;
  private readonly timers: AdminTimers;

  constructor(
    private readonly bus: EventBus<ClientEvents>,
    options: AdminActionsOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? ADMIN_ANSWER_TIMEOUT_MS;
    this.timers = options.timers ?? DEFAULT_TIMERS;
  }

  /** Starts listening for answers. Call the returned function to stop. */
  attach(): Unsubscribe {
    const offs = [
      this.bus.on('admin:result', (result) => this.answer(result.action, ok(result))),
      this.bus.on('action:denied', (denied) =>
        this.answer(denied.action, err(denied.field ?? 'denied', denied.message)),
      ),
    ];
    return () => {
      for (const off of offs) off();
    };
  }

  changeRole(userId: string, role: AssignableRole): Promise<Result<AdminResult>> {
    return this.request(ADMIN_ROLE_MESSAGE, { userId, role });
  }

  kick(userId: string): Promise<Result<AdminResult>> {
    return this.request(ADMIN_KICK_MESSAGE, { userId });
  }

  ban(userId: string): Promise<Result<AdminResult>> {
    return this.request(ADMIN_BAN_MESSAGE, { userId });
  }

  unban(userId: string): Promise<Result<AdminResult>> {
    return this.request(ADMIN_UNBAN_MESSAGE, { userId });
  }

  /** Renames the Space (Req 40.1); the server checks the name rule again. */
  rename(name: string): Promise<Result<AdminResult>> {
    return this.request(ADMIN_RENAME_MESSAGE, { name });
  }

  /** Asks for a fresh Invite_Link (Req 40.3); the answer carries the new link. */
  rotateInvite(): Promise<Result<AdminResult>> {
    return this.request(ADMIN_ROTATE_INVITE_MESSAGE, {});
  }

  /** Sends one admin message and waits for its answer. */
  request(type: AdminSendType, payload: unknown): Promise<Result<AdminResult>> {
    return new Promise((resolve) => {
      let handle: unknown = null;
      const entry: Pending = {
        settle: (result) => {
          if (handle !== null) this.timers.clearTimeout(handle);
          const queue = this.pending.get(type);
          if (queue !== undefined) {
            const index = queue.indexOf(entry);
            if (index >= 0) queue.splice(index, 1);
            if (queue.length === 0) this.pending.delete(type);
          }
          resolve(result);
        },
      };
      const queue = this.pending.get(type) ?? [];
      queue.push(entry);
      this.pending.set(type, queue);
      handle = this.timers.setTimeout(
        () => entry.settle(err('timeout', ADMIN_NO_ANSWER_MESSAGE)),
        this.timeoutMs,
      );
      this.bus.emit('admin:send', { type, payload });
    });
  }

  private answer(action: string, result: Result<AdminResult>): void {
    this.pending.get(action)?.[0]?.settle(result);
  }
}
