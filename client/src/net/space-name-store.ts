/**
 * The joined Space's name as an external store, for `useSyncExternalStore`. It is seeded
 * from the join response's `spaceName` and follows `space:renamed` on the bus (Req 40.1),
 * so the World chrome shows a rename within the same second it arrives.
 */
import { useSyncExternalStore } from 'react';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';

export class SpaceNameStore {
  private name: string | null = null;
  private readonly listeners = new Set<() => void>();

  /** The current Space name, or null before a join response has seeded it. */
  getSnapshot = (): string | null => this.name;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setName(name: string | null): void {
    if (name === this.name) return;
    this.name = name;
    for (const listener of [...this.listeners]) listener();
  }

  /** Follows `space:renamed` on the bus. A blank name is ignored. */
  attach(bus: EventBus<ClientEvents>): Unsubscribe {
    return bus.on('space:renamed', ({ name }) => {
      if (name.trim() !== '') this.setName(name);
    });
  }
}

/** The application-wide store, seeded by the World screen and fed through the bus. */
export const spaceNameStore = new SpaceNameStore();

/** The current Space name (null while unknown). */
export function useSpaceName(store: SpaceNameStore = spaceNameStore): string | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
