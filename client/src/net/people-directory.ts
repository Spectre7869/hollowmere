/**
 * Every connected User's name, look, Status, and Tile for the People_Panel (Req 22.1,
 * 22.3), local User included. A React external store (`subscribe`/`getSnapshot`) fed by
 * the bus. Movement changes the snapshot only when the User's Area changes, so the panel
 * does not re-render on every step. Updates reach the panel at once, well inside 1 s.
 */
import type { Area } from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';
import { areaNameFor, type PersonEntry } from '../ui/people-panel-state';
import type { PresenceUpdate } from './presence';

export interface PeopleDirectorySnapshot {
  local: PersonEntry | null;
  remotes: ReadonlyMap<string, PersonEntry>;
  areas: readonly Area[];
}

function entryOf(p: PresenceUpdate): PersonEntry {
  return {
    userId: p.userId,
    name: p.name,
    avatarConfig: p.avatarConfig,
    status: p.status,
    col: p.col,
    row: p.row,
    inPrivateAreaId: p.inPrivateAreaId,
  };
}

export class PeopleDirectory {
  private snapshot: PeopleDirectorySnapshot = { local: null, remotes: new Map(), areas: [] };
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribers: Unsubscribe[] = [];

  constructor(private readonly bus: EventBus<ClientEvents>) {}

  start(): void {
    if (this.unsubscribers.length > 0) return;
    this.unsubscribers.push(
      this.bus.on('presence:local', ({ presence }) => {
        this.setLocal(entryOf(presence));
      }),
      this.bus.on('presence:remote', ({ presence }) => {
        const next = entryOf(presence);
        const known = this.snapshot.remotes.get(presence.userId);
        if (known !== undefined && !this.differs(known, next)) return;
        const remotes = new Map(this.snapshot.remotes);
        remotes.set(presence.userId, next);
        this.set({ ...this.snapshot, remotes });
      }),
      this.bus.on('presence:removed', ({ userId }) => {
        if (!this.snapshot.remotes.has(userId)) return;
        const remotes = new Map(this.snapshot.remotes);
        remotes.delete(userId);
        this.set({ ...this.snapshot, remotes });
      }),
      // The local Avatar's predicted and reconciled Tiles move it between Areas.
      this.bus.on('movement:step', ({ to }) => this.moveLocal(to.col, to.row)),
      this.bus.on('movement:reconcile', ({ tile }) => this.moveLocal(tile.col, tile.row)),
    );
  }

  stop(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.listeners.clear();
  }

  /** Gives the directory the Map's Areas once the Map_File has loaded. */
  setAreas(areas: readonly Area[]): void {
    this.set({ ...this.snapshot, areas });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PeopleDirectorySnapshot => this.snapshot;

  /** True when a shown field changed: name, look, Status, or Area. */
  private differs(a: PersonEntry, b: PersonEntry): boolean {
    const { areas } = this.snapshot;
    return (
      a.name !== b.name ||
      a.avatarConfig !== b.avatarConfig ||
      a.status !== b.status ||
      areaNameFor(a, areas) !== areaNameFor(b, areas)
    );
  }

  private setLocal(next: PersonEntry): void {
    const { local } = this.snapshot;
    // The local Tile is tracked from movement events; keep it unless this is the first.
    const merged = local === null ? next : { ...next, col: local.col, row: local.row };
    if (local !== null && !this.differs(local, merged)) return;
    this.set({ ...this.snapshot, local: merged });
  }

  private moveLocal(col: number, row: number): void {
    const { local } = this.snapshot;
    if (local === null) return;
    const next = { ...local, col, row };
    // `inPrivateAreaId` is the server's view of an earlier Tile; the Map decides now.
    if (this.snapshot.areas.length > 0) next.inPrivateAreaId = '';
    if (!this.differs(local, next)) return;
    this.set({ ...this.snapshot, local: next });
  }

  private set(next: PeopleDirectorySnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
