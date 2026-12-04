/**
 * The Members panel's member list as an external store (Req 36.3, 36.5, 36.7), for
 * `useSyncExternalStore`. It loads when the panel opens and again on `members:changed`
 * while the panel is open (the server sends that only to sessions that hold `members.view`).
 * A refresh that fails keeps the rows already shown and reports the failure, so a brief
 * network error does not blank the list. An answer that arrives after a newer request was
 * started is dropped.
 */
import type { MemberListItem } from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';
import { fetchMembers, type FetchMembers } from './members-api';

export type MembersStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface MembersSnapshot {
  status: MembersStatus;
  members: readonly MemberListItem[];
  /** The failure message while `status` is `error`, otherwise null. */
  message: string | null;
}

const INITIAL: MembersSnapshot = { status: 'idle', members: [], message: null };

export interface MembersStoreOptions {
  spaceId: string;
  /** Loads the list; defaults to `GET /api/spaces/:spaceId/members`. */
  fetchMembers?: FetchMembers;
}

export class MembersStore {
  private snapshot: MembersSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private isOpen = false;
  private requestId = 0;
  private readonly load: FetchMembers;

  constructor(private readonly options: MembersStoreOptions) {
    this.load = options.fetchMembers ?? ((spaceId) => fetchMembers(spaceId));
  }

  getSnapshot = (): MembersSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The panel opened: load the list now. */
  open(): Promise<void> {
    this.isOpen = true;
    return this.refresh();
  }

  /** The panel closed: `members:changed` no longer triggers a load, and a pending one is dropped. */
  close(): void {
    this.isOpen = false;
    this.requestId += 1;
    if (this.snapshot.status === 'loading') {
      this.set({ ...this.snapshot, status: this.snapshot.members.length > 0 ? 'ready' : 'idle' });
    }
  }

  /** Loads the list again (also the retry action). */
  async refresh(): Promise<void> {
    const id = ++this.requestId;
    this.set({ ...this.snapshot, status: 'loading', message: null });
    const result = await this.load(this.options.spaceId);
    if (id !== this.requestId) return;
    if (result.ok) {
      this.set({ status: 'ready', members: result.value, message: null });
    } else {
      this.set({ ...this.snapshot, status: 'error', message: result.error.message });
    }
  }

  /** Refreshes on `members:changed` while the panel is open (Req 36.5). */
  attach(bus: EventBus<ClientEvents>): Unsubscribe {
    return bus.on('members:changed', () => {
      if (this.isOpen) void this.refresh();
    });
  }

  private set(next: MembersSnapshot): void {
    const current = this.snapshot;
    if (
      current.status === next.status &&
      current.members === next.members &&
      current.message === next.message
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
