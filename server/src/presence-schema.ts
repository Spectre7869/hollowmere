/**
 * Synchronized World_Server state (design.md, "Data Models > In-memory"),
 * declared with `@colyseus/schema`'s `schema()` and `t.*` field builders so no
 * decorator support is needed.
 */
import { schema, t } from '@colyseus/schema';
import type { CardinalDirection, Status } from '@hollowmere/shared';

export const PresenceSchema = schema(
  {
    userId: t.string(),
    mapId: t.string(),
    /** Tile column. */
    x: t.number(),
    /** Tile row. */
    y: t.number(),
    /** Facing, using the shared `CardinalDirection` names. */
    direction: t.string<CardinalDirection>(),
    /** Shared `Status`: available | busy | away | dnd (Req 21.1). */
    status: t.string<Status>(),
    /** Id of the Private_Area the Avatar stands in; '' when none. */
    inPrivateAreaId: t.string(),
    /** Serialized Avatar_Config JSON; '' until the User saves one. */
    avatarConfig: t.string(),
    name: t.string(),
    /** Monotonic per room; raised on every Presence change so clients drop stale updates (Req 11.9). */
    seq: t.number(),
  },
  'PresenceSchema',
);
export type PresenceSchema = InstanceType<typeof PresenceSchema>;

export const SpaceState = schema(
  {
    /** Presences keyed by User id: one Presence per User per Space. */
    presences: t.map(PresenceSchema),
  },
  'SpaceState',
);
export type SpaceState = InstanceType<typeof SpaceState>;
