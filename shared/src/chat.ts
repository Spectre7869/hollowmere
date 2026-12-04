/**
 * Chat routing predicates for the Chat_Service and the Chat_Panel (Req 19, 20.3).
 *
 * These are pure decisions with no I/O: the Chat_Service calls them with the
 * authoritative Presences and Space_Member records it holds, then stores and
 * delivers. Do Not Disturb Status does not affect chat; it only gates media.
 */
import { dist, type Presence } from './proximity';
import { err, ok, type Result } from './result';
import { codePointLength } from './validation';

/** A User id, as carried in Presence and Space_Member records. */
export type UserId = string;

/** The Space_Member fields the Direct_Message check uses (structurally matches the stored record). */
export interface Member {
  spaceId: string;
  userId: UserId;
  banned: boolean;
}

export const CHAT_BODY_MIN_LENGTH = 1;
export const CHAT_BODY_MAX_LENGTH = 2000;
export const CHAT_BODY_RULE_MESSAGE = 'message must be 1 to 2000 characters';

function privateAreaOf(p: Presence): string | null {
  return p.inPrivateAreaId === undefined || p.inPrivateAreaId === null || p.inPrivateAreaId === ''
    ? null
    : p.inPrivateAreaId;
}

/**
 * Recipients of a Nearby Chat_Message, sorted by User id and always including the sender.
 *
 * - Sender inside a Private_Area: every User whose `inPrivateAreaId` equals the
 *   sender's, at any distance (Req 19.2).
 * - Sender outside every Private_Area: every User outside every Private_Area whose
 *   Avatar center is within `radius` (inclusive) of the sender's (Req 19.1).
 *
 * The Private_Area comes only from `inPrivateAreaId` (the World_Server's Presence);
 * `''`, `null`, or a missing value means outside. Users on a different Map
 * (`mapId`) never receive the message, matching the media rule.
 */
export function nearbyRecipients(sender: Presence, all: Presence[], radius: number): UserId[] {
  const area = privateAreaOf(sender);
  const ids = new Set<UserId>([sender.userId]);
  for (const p of all) {
    if (p.userId === sender.userId || ids.has(p.userId)) continue;
    if (p.mapId !== sender.mapId) continue;
    if (privateAreaOf(p) !== area) continue;
    if (area === null && !(dist(sender, p) <= radius)) continue;
    ids.add(p.userId);
  }
  return [...ids].sort();
}

/**
 * Whether `sender` may send a Direct_Message to `recipient` (Req 19.4, 19.10).
 * Requires both to be Space_Members of the same Space and neither to be banned;
 * a missing recipient record (`null`) is rejected. Whether the recipient is
 * connected does not matter: delivery to an offline recipient is simply skipped.
 */
export function dmAllowed(sender: Member, recipient: Member | null): boolean {
  if (recipient === null) return false;
  if (sender.banned || recipient.banned) return false;
  return sender.spaceId === recipient.spaceId;
}

/**
 * Validates a Chat_Message body (Req 19.6). Accepts 1 to 2000 Unicode code points
 * (the same counting as name validation, so "👻" is 1 character) that are not
 * entirely whitespace (per `String.prototype.trim`). The body is returned
 * unchanged: it is not trimmed, so the message arrives exactly as typed.
 */
export function validateChatBody(body: string): Result<string> {
  if (typeof body !== 'string') return err('body', CHAT_BODY_RULE_MESSAGE);
  const len = codePointLength(body);
  if (len < CHAT_BODY_MIN_LENGTH || len > CHAT_BODY_MAX_LENGTH) {
    return err('body', CHAT_BODY_RULE_MESSAGE);
  }
  if (body.trim() === '') return err('body', CHAT_BODY_RULE_MESSAGE);
  return ok(body);
}

/** Anything with an id and a createdAt timestamp (epoch milliseconds or a Date). */
export interface Timestamped {
  id: string;
  createdAt: number | Date;
}

function timeOf(t: number | Date): number {
  return typeof t === 'number' ? t : t.getTime();
}

/**
 * Returns a new array ordered oldest first by createdAt (Req 20.3, 19.8). Messages
 * with the same createdAt are ordered by id, so the order is deterministic
 * regardless of input order. The input array is not modified.
 */
export function sortByCreatedAt<T extends Timestamped>(messages: readonly T[]): T[] {
  return [...messages].sort((a, b) => {
    const d = timeOf(a.createdAt) - timeOf(b.createdAt);
    if (d !== 0) return d;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Per-User chat rate limit applied by the Chat_Service to accepted sends. The
 * requirements set no rate; this is a lenient room guard that a person typing
 * never reaches: at most 5 messages in any 2-second sliding window.
 */
export interface ChatRateLimit {
  max: number;
  windowMs: number;
}

export const CHAT_RATE_LIMIT: Readonly<ChatRateLimit> = Object.freeze({ max: 5, windowMs: 2000 });
export const CHAT_RATE_MESSAGE = 'You are sending messages too quickly. Wait a moment.';

/** Send times (ms) of the accepted messages still inside the window, oldest first. */
export type ChatRateState = readonly number[];

export const INITIAL_CHAT_RATE: ChatRateState = Object.freeze([]);

/**
 * Decides whether a send at `now` is allowed. Sends older than `windowMs` drop out of
 * the window; when fewer than `max` remain the send is allowed and recorded. A refused
 * send is not recorded, so a User who keeps trying is let through as soon as the
 * oldest accepted send leaves the window.
 */
export function chatRateCheck(
  state: ChatRateState,
  now: number,
  limit: ChatRateLimit = CHAT_RATE_LIMIT,
): { allowed: boolean; state: ChatRateState } {
  const recent = state.filter((t) => t > now - limit.windowMs && t <= now);
  if (recent.length >= limit.max) return { allowed: false, state: recent };
  return { allowed: true, state: [...recent, now] };
}
