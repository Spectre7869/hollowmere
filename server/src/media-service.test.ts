import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasPermission,
  type GameMap,
  type MediaPeers,
  type Presence,
  type SpaceRole,
  type Status,
} from '@hollowmere/shared';
import {
  createMediaService,
  liveKitRoomName,
  RECOMPUTE_DELAY_MS,
  SpaceMediaSync,
  TRACK_POLL_INTERVAL_MS,
  type ListedParticipant,
  type LiveKitGateway,
} from './media-service';

const SPACE = 'space-1';
const ROOM = liveKitRoomName(SPACE);
/** Every change must reach LiveKit within this (Req 13.1, 13.2, 13.5, 13.7, 18.2–18.4, 26.3). */
const DEADLINE_MS = 2000;

/** 20×10 open floor with one Private_Area, "Library", at columns 10–14, rows 0–4. */
function makeMap(): GameMap {
  const width = 20;
  const height = 10;
  const empty = (): number[] => new Array<number>(width * height).fill(0);
  return {
    width,
    height,
    tileSize: 32,
    layers: {
      floor: new Array<number>(width * height).fill(1),
      walls: empty(),
      objects: empty(),
      aboveAvatar: empty(),
      effects: empty(),
    },
    objects: [],
    areas: [{ name: 'Library', type: 'private', col: 10, row: 0, w: 5, h: 5 }],
  };
}

/** An in-memory LiveKit room: participants, their tracks, and who subscribes to what. */
class FakeLiveKit implements LiveKitGateway {
  readonly participants = new Map<string, { sid: string; tracks: string[] }>();
  readonly subs = new Map<string, Set<string>>();
  readonly updates: { identity: string; trackSids: string[]; subscribe: boolean }[] = [];
  readonly removed: string[] = [];
  /** Screen-share permission each identity holds: from its token, then from permission calls. */
  readonly screenPermission = new Map<string, boolean>();
  readonly permissionCalls: { identity: string; allowed: boolean }[] = [];
  listCalls = 0;
  failPermission = false;
  failUpdates = false;
  failList = false;
  failToken = false;
  failRemove = false;
  /** While set, every updateSubscriptions call waits for it. */
  hold: Promise<void> | null = null;
  inFlight = new Map<string, number>();
  maxInFlight = 0;
  private nextSid = 1;

  connect(identity: string, kinds: string[] = ['audio', 'video']): void {
    this.participants.set(identity, {
      sid: `PA_${identity}_${this.nextSid++}`,
      tracks: kinds.map((k) => `TR_${identity}_${k}`),
    });
  }

  publish(identity: string, kind: string): void {
    this.participants.get(identity)!.tracks.push(`TR_${identity}_${kind}`);
  }

  /** Publisher identities whose tracks `identity` is subscribed to, sorted. */
  hears(identity: string): string[] {
    const owners = new Set<string>();
    for (const sid of this.subs.get(identity) ?? []) {
      for (const [owner, p] of this.participants) if (p.tracks.includes(sid)) owners.add(owner);
    }
    return [...owners].sort();
  }

  async createToken(
    room: string,
    identity: string,
    _name?: string,
    opts?: { canShareScreen: boolean },
  ): Promise<string> {
    if (this.failToken) throw new Error('signing failed');
    this.screenPermission.set(identity, opts?.canShareScreen === true);
    return `jwt-for-${identity}-in-${room}`;
  }

  async listParticipants(room: string): Promise<ListedParticipant[]> {
    expect(room).toBe(ROOM);
    this.listCalls += 1;
    if (this.failList)
      throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    return [...this.participants].map(([identity, p]) => ({
      identity,
      sid: p.sid,
      trackSids: [...p.tracks],
      // Only the screen-aware tests publish screens; others leave the field off like old fakes.
      ...(p.tracks.some((t) => t.endsWith('_screen'))
        ? { screenTrackSids: p.tracks.filter((t) => t.endsWith('_screen')) }
        : {}),
    }));
  }

  async updateSubscriptions(
    room: string,
    identity: string,
    trackSids: string[],
    subscribe: boolean,
  ): Promise<void> {
    expect(room).toBe(ROOM);
    const running = (this.inFlight.get(identity) ?? 0) + 1;
    this.inFlight.set(identity, running);
    this.maxInFlight = Math.max(this.maxInFlight, running);
    try {
      if (this.hold) await this.hold;
      if (this.failUpdates) throw new Error('LiveKit unavailable');
      if (!this.participants.has(identity)) throw new Error('participant not found');
      this.updates.push({ identity, trackSids: [...trackSids], subscribe });
      const set = this.subs.get(identity) ?? new Set<string>();
      for (const sid of trackSids) {
        if (subscribe) set.add(sid);
        else set.delete(sid);
      }
      this.subs.set(identity, set);
    } finally {
      this.inFlight.set(identity, (this.inFlight.get(identity) ?? 1) - 1);
    }
  }

  async setScreenSharePermission(room: string, identity: string, allowed: boolean): Promise<void> {
    expect(room).toBe(ROOM);
    if (this.failPermission) throw new Error('permission update failed');
    this.permissionCalls.push({ identity, allowed });
    this.screenPermission.set(identity, allowed);
    const p = this.participants.get(identity);
    if (allowed || p === undefined) return;
    // LiveKit unpublishes a source that is no longer allowed, which ends the share.
    const ended = p.tracks.filter((t) => t.endsWith('_screen'));
    p.tracks = p.tracks.filter((t) => !t.endsWith('_screen'));
    for (const set of this.subs.values()) for (const sid of ended) set.delete(sid);
  }

  async removeParticipant(room: string, identity: string): Promise<void> {
    expect(room).toBe(ROOM);
    if (this.failRemove) throw new Error('remove failed');
    this.removed.push(identity);
    const gone = this.participants.get(identity);
    this.participants.delete(identity);
    this.subs.delete(identity);
    // LiveKit ends every subscription to a removed participant's tracks.
    for (const set of this.subs.values()) for (const sid of gone?.tracks ?? []) set.delete(sid);
  }
}

interface Harness {
  media: SpaceMediaSync;
  lk: FakeLiveKit;
  people: Map<string, Presence>;
  pushes: { userId: string; peers: string[] }[];
  logs: string[];
  reads: () => number;
  /** Places or updates a User and tells the service, as SpaceWorld does. */
  put(userId: string, col: number, row: number, status?: Status): void;
  leave(userId: string): void;
  /** Advances fake time and waits for every LiveKit call to finish. */
  after(ms: number): Promise<void>;
  lastPeers(userId: string): string[] | undefined;
  /** Role cache the room reads; Users not listed are Members. */
  roles: Map<string, SpaceRole>;
}

function setup(
  gateway: 'fake' | 'off' = 'fake',
  screenRoles: 'by-role' | 'absent' = 'by-role',
): Harness {
  const lk = new FakeLiveKit();
  const people = new Map<string, Presence>();
  const pushes: Harness['pushes'] = [];
  const logs: string[] = [];
  let reads = 0;
  const roles = new Map<string, SpaceRole>();
  const media = createMediaService({
    gateway: gateway === 'fake' ? lk : null,
    log: (m) => logs.push(m),
  }).openSpace({
    spaceId: SPACE,
    map: makeMap(),
    presences: () => {
      reads += 1;
      return [...people.values()].map((p) => ({ ...p }));
    },
    sendPeers: (userId, message: MediaPeers) => pushes.push({ userId, peers: message.peers }),
    ...(screenRoles === 'by-role'
      ? {
          canShareScreen: (userId: string) =>
            hasPermission(roles.get(userId) ?? 'MEMBER', 'screen.share'),
        }
      : {}),
  }) as SpaceMediaSync;
  return {
    media,
    lk,
    people,
    pushes,
    logs,
    roles,
    reads: () => reads,
    put(userId, col, row, status) {
      const prev = people.get(userId);
      people.set(userId, {
        userId,
        col,
        row,
        status: status ?? prev?.status ?? 'available',
        inPrivateAreaId: col >= 10 && col < 15 && row < 5 ? 'Library' : '',
        mapId: SPACE,
      });
      media.presenceChanged();
    },
    leave(userId) {
      people.delete(userId);
      media.left(userId);
    },
    async after(ms) {
      await vi.advanceTimersByTimeAsync(ms);
      await media.idle();
    },
    lastPeers(userId) {
      return pushes.filter((p) => p.userId === userId).at(-1)?.peers;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Media_Service tokens', () => {
  it('issues a token for the Space LiveKit room with the User id as identity', async () => {
    const h = setup();
    expect(ROOM).toBe('space-space-1');
    await expect(h.media.issueToken('alice', 'Alice')).resolves.toEqual({
      token: 'jwt-for-alice-in-space-space-1',
      room: ROOM,
    });
  });

  it('returns null and logs without the error message when signing fails', async () => {
    const h = setup();
    h.lk.failToken = true;
    await expect(h.media.issueToken('alice', 'Alice')).resolves.toBeNull();
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).not.toContain('signing failed');
  });

  it('issues no token when media is off', async () => {
    const h = setup('off');
    await expect(h.media.issueToken('alice', 'Alice')).resolves.toBeNull();
  });
});

describe('Media_Service subscriptions', () => {
  it('connects a pair that comes within Proximity_Radius within 2 s (Req 13.1)', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 8, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual([]);
    expect(h.lk.updates).toEqual([]);

    h.put('b', 3, 7); // distance 3
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.lk.hears('b')).toEqual(['a']);
    expect(h.lastPeers('a')).toEqual(['b']);
    expect(h.lastPeers('b')).toEqual(['a']);
  });

  it('keeps a call between the radii and closes it past Disconnect_Radius (Req 13.2, 13.3)', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 4, 7); // 4 Tiles: between the radii, no call opens
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual([]);

    h.put('b', 3, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    const updatesWhileOpen = h.lk.updates.length;

    h.put('b', 4, 7); // still inside Disconnect_Radius: kept, no LiveKit change
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.lk.updates).toHaveLength(updatesWhileOpen);

    h.put('b', 5, 7); // 5 > 4.5
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual([]);
    expect(h.lk.hears('b')).toEqual([]);
    expect(h.lastPeers('a')).toEqual([]);
    expect(h.lastPeers('b')).toEqual([]);
  });

  it('closes every call of a User who turns on Do Not Disturb, and reopens on return (Req 13.4, 13.5, 13.8)', async () => {
    const h = setup();
    for (const id of ['a', 'b', 'c']) h.lk.connect(id);
    h.put('a', 2, 7);
    h.put('b', 0, 7);
    h.put('c', 4, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b', 'c']);

    h.put('a', 2, 7, 'dnd');
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual([]);
    expect(h.lk.hears('b')).toEqual([]);
    expect(h.lk.hears('c')).toEqual([]);
    expect(h.lastPeers('a')).toEqual([]);

    h.put('a', 2, 7, 'busy');
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b', 'c']);
    expect(h.lk.hears('b')).toEqual(['a']);
  });

  it('isolates a Private_Area on entry and rejoins proximity on exit (Req 13.7, 18.2–18.4)', async () => {
    const h = setup();
    for (const id of ['a', 'b', 'c']) h.lk.connect(id);
    h.put('a', 9, 2); // just outside the Library
    h.put('b', 8, 2); // outside, next to a
    h.put('c', 14, 4); // inside, far corner
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.lk.hears('c')).toEqual([]);

    h.put('a', 10, 2); // steps in: still 2 Tiles from b, but in another area
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['c']);
    expect(h.lk.hears('b')).toEqual([]);
    expect(h.lk.hears('c')).toEqual(['a']);
    expect(h.lastPeers('a')).toEqual(['c']);
    expect(h.lastPeers('b')).toEqual([]);

    h.put('a', 9, 2); // steps out
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.lk.hears('c')).toEqual([]);
  });

  it('closes every call of a User who leaves and removes it from LiveKit (Req 26.3)', async () => {
    const h = setup();
    for (const id of ['a', 'b', 'c']) h.lk.connect(id);
    h.put('a', 2, 7);
    h.put('b', 1, 7);
    h.put('c', 4, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('b')).toEqual(['a', 'c']);

    h.leave('a');
    await h.after(DEADLINE_MS);
    expect(h.lk.removed).toEqual(['a']);
    expect(h.lk.hears('b')).toEqual(['c']);
    expect(h.lk.hears('c')).toEqual(['b']);
    expect(h.lastPeers('b')).toEqual(['c']);
    expect(h.lastPeers('c')).toEqual(['b']);
  });

  it('does not remove a User who rejoined before the leave was applied', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    h.leave('a');
    h.put('a', 0, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.removed).toEqual([]);
    expect(h.lk.hears('a')).toEqual(['b']);
  });

  it('subscribes to a track published after the pair was decided (late track)', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b', []); // b joined LiveKit with mic and camera off
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(h.lastPeers('a')).toEqual(['b']);
    expect(h.lk.hears('a')).toEqual([]);
    expect(h.lk.hears('b')).toEqual(['a']);

    h.lk.publish('b', 'audio');
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.lk.subs.get('a')).toEqual(new Set(['TR_b_audio']));
  });

  it('subscribes a User who connects to LiveKit after its pairs were decided', async () => {
    const h = setup();
    h.lk.connect('a');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual([]);

    h.lk.connect('b');
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.lk.hears('b')).toEqual(['a']);
  });

  it('resubscribes a User who reconnected to LiveKit as a new participant', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    h.lk.connect('b'); // same identity, new SID, no subscriptions
    h.lk.subs.delete('b');
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('b')).toEqual(['a']);
  });

  it('coalesces a burst of Presence changes into one recompute and one update per User', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 9, 7);
    await h.after(DEADLINE_MS);
    const readsBefore = h.reads();

    for (let col = 8; col >= 1; col--) h.put('b', col, 7);
    await h.after(RECOMPUTE_DELAY_MS);
    expect(h.reads() - readsBefore).toBe(1);
    expect(h.lk.updates.filter((u) => u.identity === 'a')).toHaveLength(1);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.pushes.filter((p) => p.userId === 'a')).toHaveLength(1);
  });

  it('runs one LiveKit call per participant at a time and ends on the latest decision', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    let release!: () => void;
    h.lk.hold = new Promise<void>((resolve) => (release = resolve));
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await vi.advanceTimersByTimeAsync(RECOMPUTE_DELAY_MS);
    h.put('b', 8, 7); // apart again while the subscribe is still in flight
    await vi.advanceTimersByTimeAsync(RECOMPUTE_DELAY_MS);
    h.put('b', 1, 7);
    await vi.advanceTimersByTimeAsync(RECOMPUTE_DELAY_MS);
    h.put('b', 8, 7);
    await vi.advanceTimersByTimeAsync(RECOMPUTE_DELAY_MS);
    h.lk.hold = null;
    release();
    await h.after(DEADLINE_MS);
    expect(h.lk.maxInFlight).toBe(1);
    expect(h.lk.hears('a')).toEqual([]);
    expect(h.lk.hears('b')).toEqual([]);
  });

  it('survives LiveKit failures, logs once without details, and retries until applied', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.lk.failUpdates = true;
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(5 * TRACK_POLL_INTERVAL_MS);
    expect(h.lk.hears('a')).toEqual([]);
    expect(h.lastPeers('a')).toEqual(['b']); // the desired set is still pushed
    const failures = h.logs.filter((l) => l.includes('update failed'));
    expect(failures).toHaveLength(2); // one per participant, not one per retry
    for (const line of h.logs) expect(line).not.toContain('LiveKit unavailable');

    h.lk.failUpdates = false;
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
    expect(h.lk.hears('b')).toEqual(['a']);
  });

  it('keeps working when LiveKit cannot be reached at all', async () => {
    const h = setup();
    h.lk.failList = true;
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(5 * TRACK_POLL_INTERVAL_MS);
    expect(h.logs.filter((l) => l.includes('listing'))).toHaveLength(1);
    expect(h.logs.join('\n')).not.toContain('connect ECONNREFUSED');
    expect(h.lastPeers('a')).toEqual(['b']);

    h.lk.failList = false;
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b']);
  });

  it('stops polling LiveKit when the Space has no pairs', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    h.put('b', 9, 7);
    await h.after(DEADLINE_MS);
    const lists = h.lk.listCalls;
    await h.after(10 * TRACK_POLL_INTERVAL_MS);
    expect(h.lk.listCalls).toBe(lists);
  });

  it('makes no LiveKit calls after close', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    h.media.close();
    await h.after(DEADLINE_MS);
    expect(h.lk.listCalls).toBe(0);
    expect(h.lk.updates).toEqual([]);
  });
});

describe('Media_Service desired peer sets', () => {
  it('pushes each User its sorted peer set only when it changes, and again on request', async () => {
    const h = setup();
    h.put('m', 2, 7);
    h.put('z', 0, 7);
    h.put('b', 4, 7);
    await h.after(DEADLINE_MS);
    expect(h.lastPeers('m')).toEqual(['b', 'z']);
    // z (col 0) and b (col 4) are 4 Tiles apart: not paired.
    expect(h.lastPeers('z')).toEqual(['m']);
    const count = h.pushes.length;

    h.put('m', 2, 6); // still paired with both
    await h.after(DEADLINE_MS);
    expect(h.pushes).toHaveLength(count);

    h.media.resendPeers('m');
    expect(h.pushes.at(-1)).toEqual({ userId: 'm', peers: ['b', 'z'] });
  });

  it('pushes peer sets with media off, without any LiveKit call', async () => {
    const h = setup('off');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(h.lastPeers('a')).toEqual(['b']);
    expect(h.lk.listCalls).toBe(0);
    expect(h.lk.updates).toEqual([]);
  });
});

describe('Media_Service eject (Req 38.2, 39.2, 39.3)', () => {
  /** a, b, c close together with LiveKit connections and subscriptions applied. */
  async function trio(): Promise<Harness> {
    const h = setup();
    for (const id of ['a', 'b', 'c']) h.lk.connect(id);
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    h.put('c', 2, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b', 'c']);
    return h;
  }

  it('removes the participant at once, before the recompute window', async () => {
    const h = await trio();
    h.media.eject('b');
    await h.media.idle();
    expect(h.lk.removed).toEqual(['b']);
    expect(h.lk.participants.has('b')).toBe(false);
  });

  it('keeps the other participants subscribed to each other and drops the ejected peer', async () => {
    const h = await trio();
    h.media.eject('b');
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['c']);
    expect(h.lk.hears('c')).toEqual(['a']);
    expect(h.lastPeers('a')).toEqual(['c']);
    expect(h.lastPeers('c')).toEqual(['a']);
    expect(h.lk.removed).toEqual(['b']);
  });

  it('removes it again when a listing shows it re-appearing, and never subscribes it', async () => {
    const h = await trio();
    h.media.eject('b');
    await h.after(DEADLINE_MS);
    h.lk.connect('b'); // the kicked client reconnects to LiveKit with its old token
    h.lk.updates.length = 0;
    await h.after(TRACK_POLL_INTERVAL_MS + 100);
    expect(h.lk.removed).toEqual(['b', 'b']);
    expect(h.lk.participants.has('b')).toBe(false);
    expect(h.lk.updates.filter((u) => u.identity === 'b')).toEqual([]);
    expect(h.lk.hears('a')).toEqual(['c']);
  });

  it('counts an ejected User with a leftover Presence neither as peer nor as subscriber', async () => {
    const h = await trio();
    h.media.eject('b');
    h.put('b', 1, 7); // Presence still present for a moment
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('b')).toEqual([]);
    expect(h.lk.hears('a')).toEqual(['c']);
    expect(h.lastPeers('a')).toEqual(['c']);
    expect(h.pushes.filter((p) => p.userId === 'b' && p.peers.length > 0)).toHaveLength(1);
  });

  it('does not affect a rejoin by a non-ejected User', async () => {
    const h = await trio();
    h.media.eject('b');
    await h.after(DEADLINE_MS);
    h.leave('c');
    await h.after(DEADLINE_MS);
    h.lk.connect('c');
    h.put('c', 2, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['c']);
    expect(h.lk.hears('c')).toEqual(['a']);
    expect(h.lk.removed.filter((id) => id === 'b')).toEqual(['b']); // only the ejected one, once
  });

  it('retries a failed removal without throwing into the room', async () => {
    const h = await trio();
    h.lk.failRemove = true;
    expect(() => h.media.eject('b')).not.toThrow();
    await h.after(DEADLINE_MS);
    expect(h.lk.participants.has('b')).toBe(true);
    expect(h.logs.filter((l) => l.includes('update failed'))).toHaveLength(1);
    expect(h.logs.join('\n')).not.toContain('remove failed');
    h.lk.failRemove = false;
    await h.after(DEADLINE_MS);
    expect(h.lk.participants.has('b')).toBe(false);
    expect(h.lk.hears('a')).toEqual(['c']);
  });

  it('lets a legitimately rejoined User back in after admit, and on a new token', async () => {
    const h = await trio();
    h.media.eject('b');
    await h.after(DEADLINE_MS);
    h.media.admit('b');
    h.lk.connect('b');
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b', 'c']);
    expect(h.lk.hears('b')).toEqual(['a', 'c']);

    h.media.eject('c');
    await h.after(DEADLINE_MS);
    await h.media.issueToken('c', 'C'); // the join path issues a token
    h.lk.connect('c');
    h.put('c', 2, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.hears('a')).toEqual(['b', 'c']);
  });

  it('only records the ejection when media is off', async () => {
    const h = setup('off');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    h.media.eject('b');
    await h.after(DEADLINE_MS);
    expect(h.lastPeers('a')).toEqual([]);
    expect(h.lk.removed).toEqual([]);
  });
});

describe('Media_Service screen shares (Req 52.5–52.8, 52.14, 37.8, 18.6)', () => {
  const ALL = ['audio', 'video', 'screen'];
  const tracksOf = (id: string, kinds: string[] = ALL): string[] =>
    kinds.map((k) => `TR_${id}_${k}`).sort();
  /** Sorted track SIDs `viewer` is subscribed to. */
  const seen = (h: Harness, viewer: string): string[] => [...(h.lk.subs.get(viewer) ?? [])].sort();

  it('subscribes a viewer to a screen track exactly when it is subscribed to that sharer’s audio', async () => {
    const h = setup();
    h.lk.connect('a', ALL);
    h.lk.connect('b');
    h.lk.connect('c');
    h.put('a', 0, 7);
    h.put('b', 2, 7);
    h.put('c', 12, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toEqual(tracksOf('a'));
    expect(seen(h, 'c')).toEqual([]);
    expect(seen(h, 'a')).toEqual(tracksOf('b', ['audio', 'video']));
    // Every viewer that has the audio has the screen, and no other does.
    for (const viewer of ['a', 'b', 'c']) {
      const subs = h.lk.subs.get(viewer) ?? new Set<string>();
      expect(subs.has('TR_a_screen')).toBe(subs.has('TR_a_audio'));
    }
  });

  it('follows approach and separation with the hysteresis of audio', async () => {
    const h = setup();
    h.lk.connect('a', ALL);
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 9, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toEqual([]);

    h.put('b', 3, 7); // within Proximity_Radius
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');

    h.put('b', 4, 7); // between the radii: kept
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');

    h.put('b', 5, 7); // past Disconnect_Radius
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toEqual([]);
  });

  it('removes a screen subscription when the sharer or the viewer turns on Do Not Disturb', async () => {
    const h = setup();
    h.lk.connect('a', ALL);
    h.lk.connect('b');
    h.lk.connect('c');
    h.put('a', 2, 7);
    h.put('b', 0, 7);
    h.put('c', 4, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');
    expect(seen(h, 'c')).toContain('TR_a_screen');

    h.put('a', 2, 7, 'dnd'); // sharing continues, but nobody is in the audience (Req 52.7)
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toEqual([]);
    expect(seen(h, 'c')).toEqual([]);
    expect(h.lk.participants.get('a')!.tracks).toContain('TR_a_screen');

    h.put('a', 2, 7, 'available');
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');

    h.put('b', 0, 7, 'dnd'); // a viewer in Do Not Disturb sees nothing; others still do
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toEqual([]);
    expect(seen(h, 'c')).toContain('TR_a_screen');
  });

  it('moves a screen to the Private_Area group on entry and back on exit (Req 18.6)', async () => {
    const h = setup();
    h.lk.connect('a', ALL);
    h.lk.connect('b');
    h.lk.connect('c');
    h.put('a', 9, 2); // outside, next to b
    h.put('b', 8, 2);
    h.put('c', 14, 4); // inside the Library
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');
    expect(seen(h, 'c')).toEqual([]);

    h.put('a', 10, 2); // steps in
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toEqual([]);
    expect(seen(h, 'c')).toContain('TR_a_screen');

    h.put('a', 9, 2); // steps out
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');
    expect(seen(h, 'c')).toEqual([]);
  });

  it('ends a screen subscription when the sharer leaves (Req 52.14)', async () => {
    const h = setup();
    h.lk.connect('a', ALL);
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');

    h.leave('a');
    await h.after(DEADLINE_MS);
    expect(h.lk.removed).toEqual(['a']);
    expect(seen(h, 'b')).toEqual([]);
    expect(h.lastPeers('b')).toEqual([]);
  });

  it('gives two simultaneous sharers each their own audience', async () => {
    const h = setup();
    h.lk.connect('a', ALL);
    h.lk.connect('b', ALL);
    h.lk.connect('c');
    // c–a and a–b are within range; c–b are not.
    h.put('c', 0, 7);
    h.put('a', 3, 7);
    h.put('b', 6, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'c')).toEqual(tracksOf('a'));
    expect(seen(h, 'a')).toEqual([...tracksOf('b'), 'TR_c_audio', 'TR_c_video'].sort());
    expect(seen(h, 'b')).toEqual(tracksOf('a'));
    expect(h.lk.hears('c')).toEqual(['a']);
  });

  it('never subscribes anyone to a Guest’s screen track, and the Guest’s token lacks the source', async () => {
    const h = setup();
    h.roles.set('g', 'GUEST');
    h.lk.connect('g', ALL); // a screen published despite the token: still never subscribed
    h.lk.connect('m');
    h.put('g', 0, 7);
    h.put('m', 1, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'm')).toEqual(tracksOf('g', ['audio', 'video']));
    expect(h.lk.updates.flatMap((u) => u.trackSids)).not.toContain('TR_g_screen');

    await h.media.issueToken('g', 'Guest');
    await h.media.issueToken('m', 'Member');
    expect(h.lk.screenPermission.get('g')).toBe(false);
    expect(h.lk.screenPermission.get('m')).toBe(true);
    h.roles.set('o', 'OWNER');
    h.roles.set('d', 'ADMIN');
    await h.media.issueToken('o', 'Owner');
    await h.media.issueToken('d', 'Admin');
    expect(h.lk.screenPermission.get('o')).toBe(true);
    expect(h.lk.screenPermission.get('d')).toBe(true);
  });

  it('enables the screen when a Guest is promoted to Member (Req 37.8, 52.8)', async () => {
    const h = setup();
    h.roles.set('g', 'GUEST');
    h.lk.connect('g', ALL);
    h.lk.connect('m');
    h.put('g', 0, 7);
    h.put('m', 1, 7);
    await h.media.issueToken('g', 'Guest');
    await h.after(DEADLINE_MS);
    expect(seen(h, 'm')).not.toContain('TR_g_screen');

    h.roles.set('g', 'MEMBER');
    h.media.roleChanged('g');
    await h.after(DEADLINE_MS);
    expect(h.lk.permissionCalls).toEqual([{ identity: 'g', allowed: true }]);
    expect(seen(h, 'm')).toContain('TR_g_screen');
  });

  it('disables the screen and ends the share when a Member is demoted to Guest', async () => {
    const h = setup();
    h.lk.connect('m', ALL);
    h.lk.connect('v');
    h.put('m', 0, 7);
    h.put('v', 1, 7);
    await h.media.issueToken('m', 'Member');
    await h.after(DEADLINE_MS);
    expect(seen(h, 'v')).toContain('TR_m_screen');
    expect(h.lk.permissionCalls).toEqual([]);

    h.roles.set('m', 'GUEST');
    h.media.roleChanged('m');
    await h.after(DEADLINE_MS);
    expect(h.lk.permissionCalls).toEqual([{ identity: 'm', allowed: false }]);
    expect(h.lk.participants.get('m')!.tracks).not.toContain('TR_m_screen');
    expect(seen(h, 'v')).toEqual(tracksOf('m', ['audio', 'video']));
  });

  it('applies a Role change even when no token of this service is known for the User', async () => {
    const h = setup();
    h.lk.connect('m', ALL); // joined LiveKit earlier than this service instance knows
    h.lk.connect('v');
    h.put('m', 0, 7);
    h.put('v', 1, 7);
    await h.after(DEADLINE_MS);
    expect(h.lk.permissionCalls).toEqual([]);

    h.roles.set('m', 'GUEST');
    h.media.roleChanged('m');
    await h.after(DEADLINE_MS);
    expect(h.lk.permissionCalls).toEqual([{ identity: 'm', allowed: false }]);
    expect(seen(h, 'v')).not.toContain('TR_m_screen');
  });

  it('retries a failed permission update and meanwhile keeps the screen from viewers', async () => {
    const h = setup();
    h.lk.connect('m', ALL);
    h.lk.connect('v');
    h.put('m', 0, 7);
    h.put('v', 1, 7);
    await h.media.issueToken('m', 'Member');
    await h.after(DEADLINE_MS);
    h.lk.failPermission = true;
    h.roles.set('m', 'GUEST');
    h.media.roleChanged('m');
    await h.after(3 * TRACK_POLL_INTERVAL_MS);
    expect(h.lk.permissionCalls).toEqual([]);
    expect(seen(h, 'v')).not.toContain('TR_m_screen');
    expect(h.logs.filter((l) => l.includes('update failed'))).toHaveLength(1);
    expect(h.logs.join('\n')).not.toContain('permission update failed');

    h.lk.failPermission = false;
    await h.after(2 * TRACK_POLL_INTERVAL_MS);
    expect(h.lk.permissionCalls).toEqual([{ identity: 'm', allowed: false }]);
  });

  it('never subscribes anyone to a screen track of an ejected User (Req 52.14)', async () => {
    const h = setup();
    h.lk.connect('a', ALL);
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toContain('TR_a_screen');

    h.media.eject('a');
    await h.after(DEADLINE_MS);
    expect(h.lk.removed).toEqual(['a']);
    expect(seen(h, 'b')).toEqual([]);

    h.lk.updates.length = 0;
    h.lk.connect('a', ALL); // the ejected client reconnects with its old token
    h.put('a', 0, 7); // and a stale Presence is still around
    await h.after(DEADLINE_MS + TRACK_POLL_INTERVAL_MS);
    expect(h.lk.removed).toEqual(['a', 'a']);
    expect(h.lk.updates.filter((u) => u.subscribe)).toEqual([]);
    expect(seen(h, 'b')).toEqual([]);
  });

  it('picks up a screen track published after the pair was decided', async () => {
    const h = setup();
    h.lk.connect('a');
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(seen(h, 'b')).toEqual(tracksOf('a', ['audio', 'video']));

    h.lk.publish('a', 'screen');
    await h.after(TRACK_POLL_INTERVAL_MS + RECOMPUTE_DELAY_MS);
    expect(seen(h, 'b')).toEqual(tracksOf('a'));
  });

  it('treats an absent canShareScreen as no one may share', async () => {
    const h = setup('fake', 'absent');
    h.lk.connect('a', ALL);
    h.lk.connect('b');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.media.issueToken('a', 'A');
    await h.after(DEADLINE_MS);
    expect(h.lk.screenPermission.get('a')).toBe(false);
    expect(seen(h, 'b')).toEqual(tracksOf('a', ['audio', 'video']));
  });

  it('does nothing for a Role change while media is off', async () => {
    const h = setup('off');
    h.put('a', 0, 7);
    h.put('b', 1, 7);
    await h.after(DEADLINE_MS);
    expect(() => h.media.roleChanged('a')).not.toThrow();
    await h.after(DEADLINE_MS);
    expect(h.lk.listCalls).toBe(0);
    expect(h.lk.permissionCalls).toEqual([]);
    expect(h.lastPeers('a')).toEqual(['b']);
  });
});
