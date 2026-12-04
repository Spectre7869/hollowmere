/**
 * The local User's Role as an external store (Req 35.8, 35.10), for `useSyncExternalStore`.
 * It is fed by the `role` message (as `role:changed` on the bus). Until the first `role`
 * message arrives the Role is unknown and no Permission is held. The server checks every
 * request regardless; this only decides which controls to show.
 */
import { useSyncExternalStore } from 'react';
import { hasPermission, type Permission, type SpaceRole } from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';

export class RoleStore {
  private role: SpaceRole | null = null;
  private readonly listeners = new Set<() => void>();

  /** The current Role, or null before the server has sent one. */
  getSnapshot = (): SpaceRole | null => this.role;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setRole(role: SpaceRole | null): void {
    if (role === this.role) return;
    this.role = role;
    for (const listener of [...this.listeners]) listener();
  }

  /** Whether the local Role holds `permission`; false while the Role is unknown. */
  hasPermission(permission: Permission): boolean {
    return this.role !== null && hasPermission(this.role, permission);
  }

  /** Follows `role:changed` on the bus. */
  attach(bus: EventBus<ClientEvents>): Unsubscribe {
    return bus.on('role:changed', ({ role }) => this.setRole(role));
  }
}

/** The application-wide store, fed by the SpaceConnection through the bus. */
export const roleStore = new RoleStore();

/** The local Role (null while unknown). */
export function useRole(store: RoleStore = roleStore): SpaceRole | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

/** Whether the local Role holds `permission`; re-renders when the Role changes. */
export function useHasPermission(permission: Permission, store: RoleStore = roleStore): boolean {
  const role = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return role !== null && hasPermission(role, permission);
}
