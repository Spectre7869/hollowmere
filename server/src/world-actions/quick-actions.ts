/**
 * Wave, Knock, Ring, Trick or Treat, and World reaction handlers (Req 44 to 47, 59.7). Each handler parses the
 * payload, checks `world.interact` on the sender's cached Role (every Role holds it,
 * Req 44.7, 45.10, 46.11, 47.11), validates the target, counts the per-target (or per-Area)
 * and global rate buckets (Req 56.1), and only then delivers.
 *
 * Denials go to the sender only and are uniform: every invalid target of a Wave or Ring
 * (self, no Presence, other Map) gets the same `invalid` reply, and every invalid Knock
 * (unknown Area, not a Private_Area, the knocker's own Area) gets the same `invalid` reply,
 * so a denial never says who is inside a room (Req 45.5). A Do Not Disturb target gives
 * `dnd` (Req 44.3, 46.3).
 */
import { randomUUID } from 'node:crypto';
import {
  areaContaining,
  DEFAULT_PROXIMITY_CONFIG,
  hasPermission,
  KNOCK_HEARD_MESSAGE,
  KNOCK_MESSAGE,
  KNOCK_RESULT_MESSAGE,
  nearbyRecipients,
  REACTION_ICONS,
  REACTION_MESSAGE,
  REACTION_SHOWN_MESSAGE,
  RING_MESSAGE,
  RING_RECEIVED_MESSAGE,
  TRICK_OR_TREAT_CHOICES,
  TRICK_OR_TREAT_MESSAGE,
  TRICK_OR_TREAT_RECEIVED_MESSAGE,
  WAVE_MESSAGE,
  WAVE_RECEIVED_MESSAGE,
  WAVE_SHOWN_MESSAGE,
  type GameMap,
  type KnockHeard,
  type KnockResult,
  type Presence,
  type RateLimitName,
  type ReactionShown,
  type RingReceived,
  type TrickOrTreatReceived,
  type WaveReceived,
  type WaveShown,
} from '@hollowmere/shared';
import type { PresenceSchema } from '../presence-schema';
import {
  type ActorSession,
  denied,
  deniedForbidden,
  idField,
  oneOfField,
  parseOrDeny,
  rateLimited,
  type WorldActionFactory,
} from './context';

/** Reply to a Wave or Ring whose target is the sender, has no Presence, or is on another Map. */
export const TARGET_INVALID_MESSAGE = 'That person cannot be reached.';
/** Reply to a Wave or Ring whose target has Do Not Disturb Status (Req 44.3, 46.3). */
export const TARGET_DND_MESSAGE = 'That person cannot be disturbed right now.';
/** Reply to a Knock on an unknown Area, a public Area, or the knocker's own room (Req 45.5). */
export const KNOCK_INVALID_MESSAGE = 'You cannot knock there.';

export interface QuickActionDeps {
  /** The Space's Map: Private_Areas for Knock, Areas for the Ring `areaName`. */
  map: GameMap;
  /** The authoritative Presences at the moment a message arrives. */
  presences(): Presence[];
  /** Proximity_Radius for `nearbyRecipients`; defaults to the shared 3.5 Tiles. */
  proximityRadius?: number;
  /** Id of a `reaction:shown`; defaults to a random UUID. */
  newId?: () => string;
}

export function createQuickActions(deps: QuickActionDeps): WorldActionFactory {
  const radius = deps.proximityRadius ?? DEFAULT_PROXIMITY_CONFIG.proximityRadius;
  const newId = deps.newId ?? randomUUID;
  const privateAreaNames = new Set(
    deps.map.areas.filter((a) => a.type === 'private').map((a) => a.name),
  );

  return (ctx) => {
    /** The sender's session and Presence, after the payload and permission checks. */
    const sender = (
      sessionId: string,
      action: string,
    ): { actor: ActorSession; presence: PresenceSchema } | null => {
      const actor = ctx.actor(sessionId);
      if (actor === null) return null;
      if (!hasPermission(actor.role, 'world.interact')) {
        deniedForbidden(ctx, sessionId, action);
        return null;
      }
      const presence = ctx.presenceOf(actor.userId);
      // A session without a Presence is not in the World yet; nothing to act on.
      if (presence === undefined) return null;
      return { actor, presence };
    };

    /** Both buckets of a targeted action; the per-target (or per-Area) bucket first. */
    const overLimit = (
      sessionId: string,
      action: string,
      userId: string,
      perTarget: RateLimitName,
      global: RateLimitName,
      subKey: string,
    ): boolean =>
      rateLimited(ctx, sessionId, action, userId, perTarget, subKey) ||
      rateLimited(ctx, sessionId, action, userId, global);

    /**
     * Wave, Ring, and Trick or Treat target checks (Req 44.3, 44.4, 46.3, 59.7): the target Presence, or null after
     * the `invalid` or `dnd` reply.
     */
    const target = (
      sessionId: string,
      action: string,
      from: PresenceSchema,
      targetId: string,
      /** The payload field that named the target, for the denial. */
      field = 'targetId',
    ): PresenceSchema | null => {
      const presence = targetId === from.userId ? undefined : ctx.presenceOf(targetId);
      if (presence === undefined || presence.mapId !== from.mapId) {
        denied(ctx, sessionId, action, 'invalid', TARGET_INVALID_MESSAGE, { field });
        return null;
      }
      if (presence.status === 'dnd') {
        denied(ctx, sessionId, action, 'dnd', TARGET_DND_MESSAGE, { field });
        return null;
      }
      return presence;
    };

    const nearby = (userId: string): string[] => {
      const all = deps.presences();
      const self = all.find((p) => p.userId === userId);
      return self === undefined ? [userId] : nearbyRecipients(self, all, radius);
    };

    return {
      [WAVE_MESSAGE]: (sessionId, message) => {
        const parsed = parseOrDeny(ctx, sessionId, WAVE_MESSAGE, message, { targetId: idField });
        if (parsed === null) return;
        const from = sender(sessionId, WAVE_MESSAGE);
        if (from === null) return;
        const to = target(sessionId, WAVE_MESSAGE, from.presence, parsed.targetId);
        if (to === null) return;
        const userId = from.actor.userId;
        if (overLimit(sessionId, WAVE_MESSAGE, userId, 'waveTarget', 'waveAll', to.userId)) return;
        const received: WaveReceived = { fromId: userId, fromName: from.presence.name };
        ctx.sendToUser(to.userId, WAVE_RECEIVED_MESSAGE, received);
        const shown: WaveShown = { userId, at: ctx.now() };
        // The sender, the target, and everyone the sender could talk to (Req 44.2).
        const audience = new Set([userId, to.userId, ...nearby(userId)]);
        for (const id of audience) ctx.sendToUser(id, WAVE_SHOWN_MESSAGE, shown);
      },

      // Trick or Treat (Req 59.7) mirrors Wave: the same checks and denials, its own buckets.
      [TRICK_OR_TREAT_MESSAGE]: (sessionId, message) => {
        const parsed = parseOrDeny(ctx, sessionId, TRICK_OR_TREAT_MESSAGE, message, {
          to: idField,
          choice: oneOfField(TRICK_OR_TREAT_CHOICES),
        });
        if (parsed === null) return;
        const from = sender(sessionId, TRICK_OR_TREAT_MESSAGE);
        if (from === null) return;
        const to = target(sessionId, TRICK_OR_TREAT_MESSAGE, from.presence, parsed.to, 'to');
        if (to === null) return;
        const userId = from.actor.userId;
        if (
          overLimit(sessionId, TRICK_OR_TREAT_MESSAGE, userId, 'trickTarget', 'trickAll', to.userId)
        ) {
          return;
        }
        const received: TrickOrTreatReceived = {
          fromName: from.presence.name,
          choice: parsed.choice,
        };
        ctx.sendToUser(to.userId, TRICK_OR_TREAT_RECEIVED_MESSAGE, received);
      },

      [KNOCK_MESSAGE]: (sessionId, message) => {
        const parsed = parseOrDeny(ctx, sessionId, KNOCK_MESSAGE, message, { areaId: idField });
        if (parsed === null) return;
        const from = sender(sessionId, KNOCK_MESSAGE);
        if (from === null) return;
        const { areaId } = parsed;
        if (!privateAreaNames.has(areaId) || from.presence.inPrivateAreaId === areaId) {
          denied(ctx, sessionId, KNOCK_MESSAGE, 'invalid', KNOCK_INVALID_MESSAGE, {
            field: 'areaId',
          });
          return;
        }
        const userId = from.actor.userId;
        if (overLimit(sessionId, KNOCK_MESSAGE, userId, 'knockArea', 'knockAll', areaId)) return;
        // Users inside the room who are not Do Not Disturb, and nobody else (Req 45.2).
        const recipients = deps
          .presences()
          .filter(
            (p) =>
              p.userId !== userId &&
              p.mapId === from.presence.mapId &&
              p.inPrivateAreaId === areaId &&
              p.status !== 'dnd',
          );
        const heard: KnockHeard = { userId, name: from.presence.name, areaId, at: ctx.now() };
        for (const p of recipients) ctx.sendToUser(p.userId, KNOCK_HEARD_MESSAGE, heard);
        const result: KnockResult = { areaId, delivered: recipients.length };
        ctx.send(sessionId, KNOCK_RESULT_MESSAGE, result);
      },

      [RING_MESSAGE]: (sessionId, message) => {
        const parsed = parseOrDeny(ctx, sessionId, RING_MESSAGE, message, { targetId: idField });
        if (parsed === null) return;
        const from = sender(sessionId, RING_MESSAGE);
        if (from === null) return;
        const to = target(sessionId, RING_MESSAGE, from.presence, parsed.targetId);
        if (to === null) return;
        const userId = from.actor.userId;
        if (overLimit(sessionId, RING_MESSAGE, userId, 'ringTarget', 'ringAll', to.userId)) return;
        const tile = { col: from.presence.x, row: from.presence.y };
        const received: RingReceived = {
          fromId: userId,
          fromName: from.presence.name,
          areaName: areaContaining(deps.map, tile)?.name ?? '',
        };
        ctx.sendToUser(to.userId, RING_RECEIVED_MESSAGE, received);
      },

      [REACTION_MESSAGE]: (sessionId, message) => {
        const parsed = parseOrDeny(ctx, sessionId, REACTION_MESSAGE, message, {
          icon: oneOfField(REACTION_ICONS),
        });
        if (parsed === null) return;
        const from = sender(sessionId, REACTION_MESSAGE);
        if (from === null) return;
        const userId = from.actor.userId;
        if (rateLimited(ctx, sessionId, REACTION_MESSAGE, userId, 'reaction')) return;
        const shown: ReactionShown = { id: newId(), userId, icon: parsed.icon, at: ctx.now() };
        // Do Not Disturb Users nearby see it too (Req 47.3, 47.8).
        for (const id of nearby(userId)) ctx.sendToUser(id, REACTION_SHOWN_MESSAGE, shown);
      },
    };
  };
}
