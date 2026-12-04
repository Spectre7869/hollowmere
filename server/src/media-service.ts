/**
 * The Media_Service: turns authoritative Presence into LiveKit subscriptions.
 *
 * The decision is the pure `computeSubscriptions` from `shared`, fed only with the
 * World_Server's Presence (Req 13.6). This module holds the side effects: it diffs the
 * decided pairs against the subscriptions it has applied in LiveKit and applies the
 * difference through a `LiveKitGateway` (the LiveKit server SDK in production, a fake in
 * tests). Each Space is one LiveKit room, and both Proximity_Calls and Private_Area_Calls
 * are expressed as the same pairwise subscription set (Req 13, 18.2–18.4).
 *
 * Timing (every change applied within 2 s):
 * - A Presence change schedules one recompute `RECOMPUTE_DELAY_MS` later; further changes
 *   inside that window join the same recompute, so a burst of steps costs one decision.
 * - Unsubscribes use the applied record and need no lookup, so a separation, a DND
 *   change, or a Private_Area entry is applied right after the recompute.
 * - Subscribes need track SIDs. The service lists the room's participants
 *   (`listParticipants`) right after a recompute adds a pair, and every
 *   `TRACK_POLL_INTERVAL_MS` while any pair or applied subscription exists. A track
 *   published after its pair was decided is therefore subscribed within one poll
 *   interval. Polling needs no public webhook endpoint and no LiveKit webhook config.
 * - LiveKit calls for one participant run one at a time, always against the latest
 *   decision. A failed call leaves the applied record unchanged, so the next poll retries
 *   it; failures are logged without request data and never throw into the room.
 *
 * After every recompute each User whose desired peer set changed is sent that set, which
 * the client uses to stop retrying peers that are no longer eligible (Req 13.11).
 */
import {
  computeSubscriptions,
  DEFAULT_PROXIMITY_CONFIG,
  pairKey,
  type GameMap,
  type MediaPeers,
  type MediaToken,
  type PairKey,
  type Presence,
  type ProximityConfig,
  screenShareAudience,
} from '@hollowmere/shared';
import { SYSTEM_TIMERS, type MediaHooks, type TimerHandle, type Timers } from './space-world';

/** Delay that coalesces a burst of Presence changes into one recompute. */
export const RECOMPUTE_DELAY_MS = 100;
/** How often published tracks are listed while the Space has any media pair. */
export const TRACK_POLL_INTERVAL_MS = 1000;

/** A LiveKit participant and the SIDs of the tracks it publishes. */
export interface ListedParticipant {
  identity: string;
  /** Participant SID; a new SID means a new connection that holds no subscriptions yet. */
  sid: string;
  trackSids: string[];
  /**
   * The subset of `trackSids` whose source is screen share (Req 52.5). Optional so a gateway
   * that publishes no screens can omit it; absent means none.
   */
  screenTrackSids?: string[];
}

/** The LiveKit server operations the Media_Service uses. */
export interface LiveKitGateway {
  /** Signs a join token for `identity` in `room`. Needs no network. */
  createToken(
    room: string,
    identity: string,
    name: string,
    opts?: { canShareScreen: boolean },
  ): Promise<string>;
  /** Connected participants of `room`; an empty list when the room has none. */
  listParticipants(room: string): Promise<ListedParticipant[]>;
  updateSubscriptions(
    room: string,
    identity: string,
    trackSids: string[],
    subscribe: boolean,
  ): Promise<void>;
  /** Disconnects `identity` from `room`, ending every call it has. */
  removeParticipant(room: string, identity: string): Promise<void>;
  /**
   * Allows or forbids `identity` to publish a screen share on its live connection.
   * Forbidding ends an active share (Req 52.8).
   */
  setScreenSharePermission(room: string, identity: string, allowed: boolean): Promise<void>;
}

export interface SpaceMediaOptions {
  spaceId: string;
  map: GameMap;
  /** The World_Server's current Presences; the only input to the decision (Req 13.6). */
  presences: () => Presence[];
  /** Delivers a `media:peers` message to the User's connected session. */
  sendPeers: (userId: string, message: MediaPeers) => void;
  /**
   * Whether the User's Role holds `screen.share` (Req 52.8), read from the room's role cache.
   * Absent means no one may share: the Media_Service knows no Roles itself, so it fails closed.
   */
  canShareScreen?: (userId: string) => boolean;
}

/** The media side of one Space, owned by its SpaceRoom. */
export interface SpaceMedia extends MediaHooks {
  /** A LiveKit token for the joining User, or null when media is off or signing failed. */
  issueToken(userId: string, name: string): Promise<MediaToken | null>;
  /** Sends the User its current desired peer set again (after a reconnection). */
  resendPeers(userId: string): void;
  /**
   * Removes the User from LiveKit at once (kick or ban, Req 38.2, 39.2) and keeps it out:
   * it is never subscribed or counted as a peer again, and every listing that shows it
   * removes it again (Req 39.3), until dmit lifts the ejection.
   */
  eject(userId: string): void;
  /**
   * Lifts an ejection because the User legitimately joined again (a kicked User may rejoin
   * at once, Req 38.3; an unbanned member, Req 39.5). issueToken calls it too, so the join
   * path needs no separate call. A banned User never reaches a join, so is never admitted.
   */
  admit(userId: string): void;
  /**
   * The User's Role changed: re-applies its screen-share permission in LiveKit within 2 s and
   * re-decides who receives its screen (Req 37.8, 52.8). Does nothing when media is off.
   */
  roleChanged(userId: string): void;
  /** Stops every timer; later calls do nothing. */
  close(): void;
}

export interface MediaService {
  openSpace(options: SpaceMediaOptions): SpaceMedia;
}

export interface MediaServiceOptions {
  /** null turns LiveKit off: peer sets are still pushed, but no token or LiveKit call is made. */
  gateway: LiveKitGateway | null;
  proximity?: ProximityConfig;
  timers?: Timers;
  /** Error sink; receives no tokens, secrets, or request data. */
  log?: (message: string) => void;
}

/** LiveKit room name of a Space: one LiveKit room per Space. */
export function liveKitRoomName(spaceId: string): string {
  return `space-${spaceId}`;
}

export function createMediaService(options: MediaServiceOptions): MediaService {
  return {
    openSpace: (space) => new SpaceMediaSync(space, options),
  };
}

interface Worker {
  /** The running pass, or null when idle. */
  done: Promise<void> | null;
  /** Another pass was requested while one was running. */
  dirty: boolean;
  /** The last call for this participant failed; the next success is logged. */
  failing: boolean;
}

interface ListedState {
  sid: string;
  tracks: ReadonlySet<string>;
  /** The screen-share subset of `tracks`. */
  screens: ReadonlySet<string>;
}

export class SpaceMediaSync implements SpaceMedia {
  private readonly room: string;
  private readonly gateway: LiveKitGateway | null;
  private readonly proximity: ProximityConfig;
  private readonly timers: Timers;
  private readonly log: (message: string) => void;

  /** The last decision; also the `previous` set that gives hysteresis (Req 13.3). */
  private desired = new Set<PairKey>();
  /** userId → peer set last sent to that User. */
  private readonly pushed = new Map<string, string[]>();
  /** identity → participant from the last successful listing; null before the first one. */
  private listed: Map<string, ListedState> | null = null;
  /** identity → track SIDs it is subscribed to through this service. */
  private readonly applied = new Map<string, Set<string>>();
  /** Users whose leave the next recompute confirms. */
  private readonly leaving = new Set<string>();
  /** Users that left and are not back; removed from the LiveKit room. */
  private readonly departed = new Set<string>();
  /** Users removed by a kick or ban: never subscribed or counted, removed on every listing. */
  private readonly ejected = new Set<string>();
  /** sharer userId → Users that receive its screen: `screenShareAudience` of the last decision. */
  private screenAudience = new Map<string, Set<string>>();
  /** userId → screen-share permission baked into the latest token issued to it. */
  private readonly tokenScreen = new Map<string, boolean>();
  /** identity → permission last applied on the live connection with that participant SID. */
  private readonly livePermission = new Map<string, { sid: string; allowed: boolean }>();
  /** Users whose Role changed and whose live permission has not been confirmed since. */
  private readonly permissionPending = new Set<string>();
  private readonly workers = new Map<string, Worker>();

  private recomputeTimer: TimerHandle | null = null;
  private pollTimer: TimerHandle | null = null;
  private listing: Promise<void> | null = null;
  private listAgain = false;
  private listingFailing = false;
  private closed = false;

  constructor(
    private readonly space: SpaceMediaOptions,
    options: MediaServiceOptions,
  ) {
    this.room = liveKitRoomName(space.spaceId);
    this.gateway = options.gateway;
    this.proximity = options.proximity ?? DEFAULT_PROXIMITY_CONFIG;
    this.timers = options.timers ?? SYSTEM_TIMERS;
    this.log = options.log ?? ((message) => console.error(message));
  }

  async issueToken(userId: string, name: string): Promise<MediaToken | null> {
    if (this.gateway === null || this.closed) return null;
    this.admit(userId); // a token is issued only to a User whose join was accepted
    const canShareScreen = this.mayShare(userId);
    try {
      const token = await this.gateway.createToken(this.room, userId, name, { canShareScreen });
      this.tokenScreen.set(userId, canShareScreen);
      return { token, room: this.room };
    } catch (error) {
      this.log(`[hollowmere] media: issuing a LiveKit token failed: ${describeError(error)}`);
      return null;
    }
  }

  presenceChanged(): void {
    if (this.closed || this.recomputeTimer !== null) return;
    this.recomputeTimer = this.timers.setTimeout(() => {
      this.recomputeTimer = null;
      this.recompute();
    }, RECOMPUTE_DELAY_MS);
  }

  left(userId: string): void {
    if (this.closed) return;
    // The recompute drops every pair with this User (Req 26.3) and, unless the User is
    // back by then, removes it from LiveKit, ending a connection its client keeps open.
    this.leaving.add(userId);
    this.presenceChanged();
  }

  eject(userId: string): void {
    if (this.closed) return;
    this.ejected.add(userId);
    this.permissionPending.delete(userId);
    this.tokenScreen.delete(userId);
    this.livePermission.delete(userId);
    this.leaving.delete(userId);
    this.departed.delete(userId);
    // Drop its pairs and push the peers' new sets after the usual recompute window.
    this.presenceChanged();
    if (this.gateway !== null) void this.removeEjected(userId);
    this.updatePolling();
  }

  roleChanged(userId: string): void {
    if (this.closed || this.gateway === null) return;
    this.permissionPending.add(userId);
    // The decision itself is unchanged, but this schedules a recompute so every viewer is
    // reconciled against the new Role, and a listing so the permission reaches LiveKit now.
    this.presenceChanged();
    void this.refreshTracks();
    this.updatePolling();
  }

  admit(userId: string): void {
    if (this.closed || !this.ejected.delete(userId)) return;
    this.presenceChanged();
  }

  /** Removes an ejected participant now, not after the recompute window. */
  private async removeEjected(userId: string): Promise<void> {
    const gateway = this.gateway;
    if (gateway === null) return;
    let worker = this.workers.get(userId);
    if (worker === undefined) {
      worker = { done: null, dirty: false, failing: false };
      this.workers.set(userId, worker);
    }
    const ok = await this.call(worker, () => gateway.removeParticipant(this.room, userId));
    if (!ok) return; // failing: the poll lists the room and removes it again
    this.listed?.delete(userId);
    this.applied.delete(userId);
    if (worker.done === null && !this.listed?.has(userId)) this.workers.delete(userId);
  }

  resendPeers(userId: string): void {
    if (this.closed) return;
    const peers = this.pushed.get(userId) ?? [];
    this.space.sendPeers(userId, { peers: [...peers] });
  }

  close(): void {
    this.closed = true;
    this.recomputeTimer?.clear();
    this.recomputeTimer = null;
    this.pollTimer?.clear();
    this.pollTimer = null;
  }

  /** Resolves once no listing or LiveKit call is in flight (for tests and shutdown). */
  async idle(): Promise<void> {
    for (;;) {
      const pending = [...this.workers.values()].flatMap((w) => (w.done ? [w.done] : []));
      if (this.listing !== null) pending.push(this.listing);
      if (pending.length === 0) return;
      await Promise.all(pending);
    }
  }

  private recompute(): void {
    if (this.closed) return;
    const presences = this.space.presences().filter((p) => !this.ejected.has(p.userId));
    const next = computeSubscriptions(presences, this.space.map, this.proximity, this.desired);
    const added = [...next].some((key) => !this.desired.has(key));
    this.desired = next;
    const present = new Set(presences.map((p) => p.userId));
    // A Screen_Share goes to exactly its sharer's audio audience (Req 52.5, 52.15, 18.6).
    this.screenAudience = new Map(
      [...present].map((id) => [id, new Set(screenShareAudience(id, next))]),
    );
    // A User with no Presence gets a fresh token on its next join, so nothing is left to apply.
    for (const userId of this.permissionPending) {
      if (!present.has(userId)) this.permissionPending.delete(userId);
    }
    for (const userId of present) this.departed.delete(userId);
    for (const userId of this.leaving) if (!present.has(userId)) this.departed.add(userId);
    this.leaving.clear();
    this.pushPeers(presences);
    if (this.gateway === null) return;
    this.reconcile();
    // New pairs need the peers' track SIDs, which may not be known yet.
    if (added) void this.refreshTracks();
    this.updatePolling();
  }

  private pushPeers(presences: Presence[]): void {
    const peers = new Map<string, string[]>();
    for (const p of presences) peers.set(p.userId, []);
    const ids = [...peers.keys()];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i]!;
        const b = ids[j]!;
        if (!this.desired.has(pairKey(a, b))) continue;
        peers.get(a)!.push(b);
        peers.get(b)!.push(a);
      }
    }
    for (const userId of [...this.pushed.keys()]) {
      if (!peers.has(userId)) this.pushed.delete(userId);
    }
    for (const [userId, list] of peers) {
      list.sort();
      const previous = this.pushed.get(userId) ?? [];
      if (sameList(previous, list)) continue;
      this.pushed.set(userId, list);
      this.space.sendPeers(userId, { peers: [...list] });
    }
  }

  /** Remote User ids paired with `userId` in the current decision. */
  private peersOf(userId: string): string[] {
    return this.pushed.get(userId) ?? [];
  }

  private reconcile(): void {
    if (this.closed || this.listed === null) return;
    const identities = new Set([...this.listed.keys(), ...this.applied.keys()]);
    for (const identity of identities) this.schedule(identity);
  }

  private schedule(identity: string): void {
    let worker = this.workers.get(identity);
    if (worker === undefined) {
      worker = { done: null, dirty: false, failing: false };
      this.workers.set(identity, worker);
    }
    if (worker.done !== null) {
      worker.dirty = true;
      return;
    }
    const current = worker;
    current.done = this.drain(identity, current).finally(() => {
      current.done = null;
      const idle = !current.failing && !this.applied.has(identity);
      if (idle && !this.listed?.has(identity)) this.workers.delete(identity);
    });
  }

  /** Runs one participant's LiveKit calls in order, each pass against the latest decision. */
  private async drain(identity: string, worker: Worker): Promise<void> {
    do {
      worker.dirty = false;
      await this.applyOne(identity, worker);
    } while (worker.dirty && !this.closed);
  }

  private async applyOne(identity: string, worker: Worker): Promise<void> {
    const gateway = this.gateway;
    const listed = this.listed;
    if (gateway === null || listed === null || this.closed) return;
    const self = listed.get(identity);
    if (self === undefined) {
      // Not connected to LiveKit, so it holds no subscriptions there.
      this.applied.delete(identity);
      this.departed.delete(identity);
      if (this.ejected.has(identity)) worker.failing = false;
      return;
    }

    if (this.ejected.has(identity)) {
      await this.call(worker, () => gateway.removeParticipant(this.room, identity));
      if (!worker.failing) {
        this.applied.delete(identity);
        listed.delete(identity);
      }
      return;
    }

    if (this.departed.has(identity)) {
      await this.call(worker, () => gateway.removeParticipant(this.room, identity));
      if (!worker.failing) {
        this.departed.delete(identity);
        this.applied.delete(identity);
        listed.delete(identity);
      }
      return;
    }

    const target = new Set<string>();
    for (const peer of this.peersOf(identity)) {
      const state = listed.get(peer);
      if (state === undefined) continue;
      // A peer's screen tracks go to this User only when the peer's screen audience holds it
      // and the peer's Role may share; a Guest's screen track is never subscribed (Req 52.8).
      const screensVisible = this.mayShare(peer) && this.screenAudience.get(peer)?.has(identity);
      for (const sid of state.tracks) {
        if (state.screens.has(sid) && !screensVisible) continue;
        target.add(sid);
      }
    }
    const published = new Set<string>();
    for (const state of listed.values()) for (const sid of state.tracks) published.add(sid);

    const current = this.applied.get(identity) ?? new Set<string>();
    // A track that is no longer published has no subscription left to close.
    for (const sid of current) if (!published.has(sid)) current.delete(sid);
    this.applied.set(identity, current);

    const remove = [...current].filter((sid) => !target.has(sid)).sort();
    if (remove.length > 0) {
      const ok = await this.call(worker, () =>
        gateway.updateSubscriptions(this.room, identity, remove, false),
      );
      if (!ok) return;
      for (const sid of remove) current.delete(sid);
    }
    const add = [...target].filter((sid) => !current.has(sid)).sort();
    if (add.length > 0) {
      const ok = await this.call(worker, () =>
        gateway.updateSubscriptions(this.room, identity, add, true),
      );
      if (!ok) return;
      for (const sid of add) current.add(sid);
    }
    if (current.size === 0) this.applied.delete(identity);
    await this.syncPermission(identity, self.sid, worker);
  }

  /** True when the User's Role lets it publish a screen share. */
  private mayShare(userId: string): boolean {
    return this.space.canShareScreen?.(userId) === true;
  }

  /**
   * Makes the live screen-share permission of a connected participant match its Role. The
   * permission in force is the one this service last applied to that participant SID, else the
   * one baked into its token; a pending Role change with neither known is applied outright.
   */
  private async syncPermission(identity: string, sid: string, worker: Worker): Promise<void> {
    const gateway = this.gateway;
    if (gateway === null) return;
    const want = this.mayShare(identity);
    const live = this.livePermission.get(identity);
    const have =
      live !== undefined && live.sid === sid ? live.allowed : this.tokenScreen.get(identity);
    const pending = this.permissionPending.has(identity);
    if (have === want || (have === undefined && !pending)) {
      this.permissionPending.delete(identity);
      return;
    }
    const ok = await this.call(worker, () =>
      gateway.setScreenSharePermission(this.room, identity, want),
    );
    if (!ok) return; // failing: the poll retries
    this.livePermission.set(identity, { sid, allowed: want });
    this.permissionPending.delete(identity);
  }

  /** Runs one LiveKit call; logs the first failure of a streak and the recovery. */
  private async call(worker: Worker, run: () => Promise<void>): Promise<boolean> {
    try {
      await run();
    } catch (error) {
      if (!worker.failing) {
        this.log(`[hollowmere] media: LiveKit update failed: ${describeError(error)}`);
      }
      worker.failing = true;
      this.updatePolling(); // keep polling so the next tick retries
      return false;
    }
    if (worker.failing) this.log(`[hollowmere] media: LiveKit updates recovered`);
    worker.failing = false;
    return true;
  }

  private refreshTracks(): Promise<void> {
    if (this.listing !== null) {
      this.listAgain = true;
      return this.listing;
    }
    this.listing = this.listLoop().finally(() => {
      this.listing = null;
    });
    return this.listing;
  }

  private async listLoop(): Promise<void> {
    const gateway = this.gateway;
    if (gateway === null) return;
    do {
      this.listAgain = false;
      try {
        const participants = await gateway.listParticipants(this.room);
        if (this.closed) return;
        this.applyListing(participants);
        if (this.listingFailing) this.log('[hollowmere] media: LiveKit listing recovered');
        this.listingFailing = false;
      } catch (error) {
        if (!this.listingFailing) {
          this.log(
            `[hollowmere] media: listing LiveKit participants failed: ${describeError(error)}`,
          );
        }
        this.listingFailing = true;
      }
      this.reconcile();
    } while (this.listAgain && !this.closed);
  }

  private applyListing(participants: ListedParticipant[]): void {
    const next = new Map<string, ListedState>();
    for (const p of participants)
      next.set(p.identity, {
        sid: p.sid,
        tracks: new Set([...p.trackSids, ...(p.screenTrackSids ?? [])]),
        screens: new Set(p.screenTrackSids ?? []),
      });
    for (const identity of [...this.applied.keys()]) {
      const before = this.listed?.get(identity);
      const after = next.get(identity);
      // Gone, or reconnected as a new participant: it holds none of the old subscriptions.
      if (after === undefined || (before !== undefined && before.sid !== after.sid)) {
        this.applied.delete(identity);
      }
    }
    for (const identity of [...this.departed])
      if (!next.has(identity)) this.departed.delete(identity);
    this.listed = next;
  }

  /** Polls while any pair, applied subscription, departure, ejection, or failed call needs follow-up. */
  private updatePolling(): void {
    if (this.closed || this.gateway === null) return;
    const failing = [...this.workers.values()].some((w) => w.failing);
    const active =
      this.desired.size > 0 ||
      this.applied.size > 0 ||
      this.departed.size > 0 ||
      this.ejected.size > 0 ||
      this.permissionPending.size > 0 ||
      failing;
    if (!active) {
      this.pollTimer?.clear();
      this.pollTimer = null;
      return;
    }
    if (this.pollTimer !== null) return;
    this.pollTimer = this.timers.setTimeout(() => {
      this.pollTimer = null;
      void this.refreshTracks().then(() => this.updatePolling());
    }, TRACK_POLL_INTERVAL_MS);
  }
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Error class name and code only: LiveKit errors can carry URLs or request details. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' || typeof code === 'number'
    ? `${error.name} (${code})`
    : error.name;
}
