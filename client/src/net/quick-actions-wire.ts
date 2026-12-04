/**
 * Checks the World_Server's quick-interaction messages (Req 44 to 47) before they go on
 * the bus. Each parser returns the payload with only the protocol's fields, or null for a
 * malformed one, which the SpaceConnection drops.
 */
import {
  REACTION_ICONS,
  TRICK_OR_TREAT_CHOICES,
  type TrickOrTreatChoice,
  type TrickOrTreatReceived,
  type KnockHeard,
  type KnockResult,
  type ReactionIcon,
  type ReactionShown,
  type RingReceived,
  type WaveReceived,
  type WaveShown,
} from '@hollowmere/shared';

const ICONS: ReadonlySet<string> = new Set(REACTION_ICONS);

type Fields = Record<string, unknown>;

function fields(payload: unknown): Fields | null {
  return payload !== null && typeof payload === 'object' ? (payload as Fields) : null;
}

const isId = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** True when `icon` is one of the six Reactions. */
export function isReactionIcon(icon: unknown): icon is ReactionIcon {
  return typeof icon === 'string' && ICONS.has(icon);
}

/** True when `choice` is "treat" or "trick" (Req 59.6). */
export function isTrickOrTreatChoice(choice: unknown): choice is TrickOrTreatChoice {
  return (
    typeof choice === 'string' && (TRICK_OR_TREAT_CHOICES as readonly string[]).includes(choice)
  );
}

/** A `trickortreat:received` payload `{ fromName, choice }`, or null (Req 59.7). */
export function parseTrickOrTreatReceived(payload: unknown): TrickOrTreatReceived | null {
  const p = fields(payload);
  if (p === null || typeof p['fromName'] !== 'string' || !isTrickOrTreatChoice(p['choice'])) {
    return null;
  }
  return { fromName: p['fromName'], choice: p['choice'] };
}

/** A `wave:received` payload `{ fromId, fromName }`, or null. */
export function parseWaveReceived(payload: unknown): WaveReceived | null {
  const p = fields(payload);
  if (p === null || !isId(p['fromId']) || typeof p['fromName'] !== 'string') return null;
  return { fromId: p['fromId'], fromName: p['fromName'] };
}

/** A `wave:shown` payload `{ userId, at }`, or null. */
export function parseWaveShown(payload: unknown): WaveShown | null {
  const p = fields(payload);
  if (p === null || !isId(p['userId']) || !isTime(p['at'])) return null;
  return { userId: p['userId'], at: p['at'] };
}

/** A `knock:heard` payload `{ userId, name, areaId, at }`, or null. */
export function parseKnockHeard(payload: unknown): KnockHeard | null {
  const p = fields(payload);
  if (p === null || !isId(p['userId']) || typeof p['name'] !== 'string') return null;
  if (!isId(p['areaId']) || !isTime(p['at'])) return null;
  return { userId: p['userId'], name: p['name'], areaId: p['areaId'], at: p['at'] };
}

/** A `knock:result` payload `{ areaId, delivered }` with a count of 0 or more, or null. */
export function parseKnockResult(payload: unknown): KnockResult | null {
  const p = fields(payload);
  if (p === null || !isId(p['areaId'])) return null;
  const delivered = p['delivered'];
  if (!Number.isSafeInteger(delivered) || (delivered as number) < 0) return null;
  return { areaId: p['areaId'], delivered: delivered as number };
}

/** A `ring:received` payload `{ fromId, fromName, areaName }` (areaName may be empty), or null. */
export function parseRingReceived(payload: unknown): RingReceived | null {
  const p = fields(payload);
  if (p === null || !isId(p['fromId']) || typeof p['fromName'] !== 'string') return null;
  if (typeof p['areaName'] !== 'string') return null;
  return { fromId: p['fromId'], fromName: p['fromName'], areaName: p['areaName'] };
}

/** A `reaction:shown` payload `{ id, userId, icon, at }` with a known icon, or null. */
export function parseReactionShown(payload: unknown): ReactionShown | null {
  const p = fields(payload);
  if (p === null || !isId(p['id']) || !isId(p['userId'])) return null;
  if (!isReactionIcon(p['icon']) || !isTime(p['at'])) return null;
  return { id: p['id'], userId: p['userId'], icon: p['icon'], at: p['at'] };
}
