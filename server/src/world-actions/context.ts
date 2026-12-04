/**
 * Shared plumbing for the Phase-1 message handlers (Req 35, 56). Each handler file under
 * `world-actions/` exports a `WorldActionFactory`: a function from the narrow `WorldContext`
 * to a map of message name → handler. `space-room.ts` registers every map with `onMessage`,
 * so `space-world.ts` does not grow with each new action.
 *
 * Handlers follow one order: ignore a payload that is not an object (`parsePayload` returns
 * null), report the first invalid field (`parseOrDeny`), authorize with the Permission_Service
 * (the actor's cached `role` is only a hint for the client; privileged checks re-read the
 * member record), check the rate bucket (`rateLimited`), then change state.
 */
import {
  ACTION_DENIED_MESSAGE,
  err,
  FORBIDDEN_MESSAGE,
  ok,
  type ActionDenied,
  type RateLimitName,
  type Result,
  type SpaceRole,
} from '@hollowmere/shared';
import type { OnlineRegistry } from '../online-registry';
import type { PermissionService } from '../permission-service';
import type { PresenceSchema } from '../presence-schema';
import type { RateLimits } from '../rate-limits';

/** The session a message came from, as the World_Server knows it. */
export interface ActorSession {
  sessionId: string;
  userId: string;
  /** The Role cached on the session; updated by `setRole` before the next message is evaluated. */
  role: SpaceRole;
}

/** What a handler may use. Reads are of live World state; sends go to connected clients only. */
export interface WorldContext {
  readonly spaceId: string;
  now(): number;
  log(message: string): void;
  readonly permissions: PermissionService;
  readonly limits: RateLimits;
  readonly online: OnlineRegistry;
  /** The connected session, or null when it is unknown or dropped. */
  actor(sessionId: string): ActorSession | null;
  /** Every known session of the User (a User can have more than one open). */
  sessionsOf(userId: string): ActorSession[];
  presenceOf(userId: string): PresenceSchema | undefined;
  /** Sends one message to one session. */
  send(sessionId: string, type: string, payload: unknown): void;
  /** Sends one message to every connected session of the User. */
  sendToUser(userId: string, type: string, payload: unknown): void;
  /** Sends one message to every connected session that passes `filter` (all when omitted). */
  broadcast(type: string, payload: unknown, filter?: (session: ActorSession) => boolean): void;
  /** Updates the cached Role on every session of the User and sends each its `role` message. */
  setRole(userId: string, role: SpaceRole): void;
}

export type WorldActionHandler = (sessionId: string, message: unknown) => void | Promise<void>;
export type WorldActionMap = Readonly<Record<string, WorldActionHandler>>;
export type WorldActionFactory = (ctx: WorldContext) => WorldActionMap;

/** Message of a rate denial (Req 56.2). */
export const RATE_DENIED_MESSAGE = 'That action is too frequent. Try again in a moment.';

/** Sends the requesting session one `action:denied`; nobody else hears of it (Req 35.4). */
export function denied(
  ctx: Pick<WorldContext, 'send'>,
  sessionId: string,
  action: string,
  reason: ActionDenied['reason'],
  message: string,
  extra: { field?: string; retryAfterMs?: number } = {},
): void {
  const payload: ActionDenied = { action, reason, message };
  if (extra.field !== undefined) payload.field = extra.field;
  if (extra.retryAfterMs !== undefined) payload.retryAfterMs = extra.retryAfterMs;
  ctx.send(sessionId, ACTION_DENIED_MESSAGE, payload);
}

/** The permission denial: reason `forbidden` with the single message, whatever the target (Req 35.6). */
export function deniedForbidden(
  ctx: Pick<WorldContext, 'send'>,
  sessionId: string,
  action: string,
): void {
  denied(ctx, sessionId, action, 'forbidden', FORBIDDEN_MESSAGE);
}

/**
 * Counts one request against a rate bucket of the actor's User. Returns true, after sending
 * `action:denied` with reason `rate` and `retryAfterMs`, when the request is over its limit.
 */
export function rateLimited(
  ctx: Pick<WorldContext, 'send' | 'limits'>,
  sessionId: string,
  action: string,
  userId: string,
  name: RateLimitName,
  subKey?: string,
): boolean {
  const check = ctx.limits.check(name, userId, subKey);
  if (check.allowed) return false;
  denied(ctx, sessionId, action, 'rate', RATE_DENIED_MESSAGE, { retryAfterMs: check.retryAfterMs });
  return true;
}

/* ---------------------------------- payload parsing ---------------------------------- */

/** Longest accepted id (Req 56.4). */
export const ID_MAX_LENGTH = 128;

/** Reads one field: the parsed value, or undefined when the field is missing or invalid. */
export type FieldParser<T> = (value: unknown) => T | undefined;

/** A non-empty string id of at most 128 characters. */
export const idField: FieldParser<string> = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= ID_MAX_LENGTH
    ? value
    : undefined;

/** A string of 1 to `max` characters. */
export const textField =
  (max: number): FieldParser<string> =>
  (value) =>
    typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined;

/** One of a fixed set of strings. */
export const oneOfField =
  <T extends string>(allowed: readonly T[]): FieldParser<T> =>
  (value) =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : undefined;

export type FieldSpec = Readonly<Record<string, FieldParser<unknown>>>;
export type Parsed<S extends FieldSpec> = {
  [K in keyof S]: Exclude<ReturnType<S[K]>, undefined>;
};

/** The message as a plain object, or null for anything else (null, arrays, primitives). */
export function asObject(message: unknown): Record<string, unknown> | null {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return null;
  return message as Record<string, unknown>;
}

/**
 * Parses a payload against `spec`. Returns null when the message is not an object (ignore it
 * without a reply, Req 56.4); otherwise ok with every field, or an error naming the first
 * invalid field in `spec` order. Fields outside `spec` are dropped.
 */
export function parsePayload<S extends FieldSpec>(
  message: unknown,
  spec: S,
): Result<Parsed<S>> | null {
  const input = asObject(message);
  if (input === null) return null;
  const out: Record<string, unknown> = {};
  for (const [field, parse] of Object.entries(spec)) {
    const value = parse(input[field]);
    if (value === undefined) return err(field, `${field} is missing or invalid`);
    out[field] = value;
  }
  return ok(out as Parsed<S>);
}

/**
 * `parsePayload` plus the reply: a non-object is ignored (null), an invalid field sends
 * `action:denied` with reason `invalid` and the field name (null), and a valid payload is returned.
 */
export function parseOrDeny<S extends FieldSpec>(
  ctx: Pick<WorldContext, 'send'>,
  sessionId: string,
  action: string,
  message: unknown,
  spec: S,
): Parsed<S> | null {
  const parsed = parsePayload(message, spec);
  if (parsed === null) return null;
  if (!parsed.ok) {
    denied(ctx, sessionId, action, 'invalid', parsed.error.message, {
      field: parsed.error.field,
    });
    return null;
  }
  return parsed.value;
}
