/**
 * Names and looks of the remote Users in the Space, keyed by User id, for React chrome
 * such as the Portrait_Bar. A React external store (`subscribe`/`getSnapshot`) fed by the
 * bus's Presence events. Movement does not change the snapshot; only a new User, a new
 * name or look, or a removal does.
 */
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';

export interface RemotePerson {
  name: string;
  /** The serialized Avatar_Config from the Presence. */
  avatarConfig: string;
}

export type RemotePeopleSnapshot = ReadonlyMap<string, RemotePerson>;

export class RemotePeople {
  private snapshot: RemotePeopleSnapshot = new Map();
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribers: Unsubscribe[] = [];

  constructor(private readonly bus: EventBus<ClientEvents>) {}

  start(): void {
    if (this.unsubscribers.length > 0) return;
    this.unsubscribers.push(
      this.bus.on('presence:remote', ({ presence }) => {
        const known = this.snapshot.get(presence.userId);
        if (known?.name === presence.name && known.avatarConfig === presence.avatarConfig) return;
        const next = new Map(this.snapshot);
        next.set(presence.userId, { name: presence.name, avatarConfig: presence.avatarConfig });
        this.set(next);
      }),
      this.bus.on('presence:removed', ({ userId }) => {
        if (!this.snapshot.has(userId)) return;
        const next = new Map(this.snapshot);
        next.delete(userId);
        this.set(next);
      }),
    );
  }

  stop(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.listeners.clear();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): RemotePeopleSnapshot => this.snapshot;

  private set(next: RemotePeopleSnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
