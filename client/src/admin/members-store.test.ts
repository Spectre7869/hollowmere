import { describe, expect, it, vi } from 'vitest';
import { err, ok, type MemberListItem } from '@hollowmere/shared';
import { createEventBus, type ClientEvents } from '../bus';
import { fetchMembers, MEMBERS_LOAD_FAILED_MESSAGE, membersPath } from './members-api';
import type { FetchMembers } from './members-api';
import { MembersStore } from './members-store';

const member = (userId: string, over: Partial<MemberListItem> = {}): MemberListItem => ({
  userId,
  displayName: userId,
  role: 'MEMBER',
  banned: false,
  online: true,
  deskId: null,
  ...over,
});

/** A fetch whose answers the test resolves by hand. */
function manualFetch() {
  const calls: Array<(r: Awaited<ReturnType<FetchMembers>>) => void> = [];
  const fetchFn = vi.fn<FetchMembers>(
    () =>
      new Promise((resolve) => {
        calls.push(resolve);
      }),
  );
  return { fetchFn, calls };
}

describe('MembersStore (Req 36.3, 36.5, 36.7)', () => {
  it('loads on open: loading, then ready with the rows', async () => {
    const rows = [member('a'), member('b', { banned: true })];
    const fetchFn = vi.fn<FetchMembers>(async () => ok(rows));
    const store = new MembersStore({ spaceId: 's1', fetchMembers: fetchFn });
    expect(store.getSnapshot().status).toBe('idle');
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getSnapshot().status));
    await store.open();
    expect(fetchFn).toHaveBeenCalledWith('s1');
    expect(seen).toEqual(['loading', 'ready']);
    expect(store.getSnapshot().members).toEqual(rows);
  });

  it('reports a failure and retries with refresh', async () => {
    let fail = true;
    const store = new MembersStore({
      spaceId: 's1',
      fetchMembers: async () =>
        fail ? err('members', MEMBERS_LOAD_FAILED_MESSAGE) : ok([member('a')]),
    });
    await store.open();
    expect(store.getSnapshot()).toMatchObject({
      status: 'error',
      message: MEMBERS_LOAD_FAILED_MESSAGE,
    });
    fail = false;
    await store.refresh();
    expect(store.getSnapshot()).toMatchObject({ status: 'ready', message: null });
    expect(store.getSnapshot().members).toHaveLength(1);
  });

  it('keeps the shown rows when a refresh fails', async () => {
    let fail = false;
    const store = new MembersStore({
      spaceId: 's1',
      fetchMembers: async () => (fail ? err('members', 'down') : ok([member('a')])),
    });
    await store.open();
    fail = true;
    await store.refresh();
    expect(store.getSnapshot().status).toBe('error');
    expect(store.getSnapshot().members).toHaveLength(1);
  });

  it('refreshes on members:changed only while open', async () => {
    const bus = createEventBus<ClientEvents>();
    const fetchFn = vi.fn<FetchMembers>(async () => ok([]));
    const store = new MembersStore({ spaceId: 's1', fetchMembers: fetchFn });
    const off = store.attach(bus);
    bus.emit('members:changed', {});
    expect(fetchFn).not.toHaveBeenCalled();
    await store.open();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    bus.emit('members:changed', {});
    expect(fetchFn).toHaveBeenCalledTimes(2);
    store.close();
    bus.emit('members:changed', {});
    expect(fetchFn).toHaveBeenCalledTimes(2);
    off();
  });

  it('drops an answer that a newer request replaced', async () => {
    const { fetchFn, calls } = manualFetch();
    const store = new MembersStore({ spaceId: 's1', fetchMembers: fetchFn });
    const first = store.refresh();
    const second = store.refresh();
    calls[1]?.(ok([member('new')]));
    await second;
    calls[0]?.(ok([member('old')]));
    await first;
    expect(store.getSnapshot().members.map((m) => m.userId)).toEqual(['new']);
  });
});

describe('fetchMembers (Req 36.3)', () => {
  const response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('GETs the members path with credentials and skips bad rows', async () => {
    const doFetch = vi.fn(async () =>
      response({ members: [member('a'), { userId: 5 }, member('b', { displayName: null })] }),
    );
    const result = await fetchMembers('space 1', doFetch as unknown as typeof fetch);
    expect(doFetch).toHaveBeenCalledWith(
      membersPath('space 1'),
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );
    expect(membersPath('space 1')).toBe('/api/spaces/space%201/members');
    expect(result.ok && result.value.map((m) => m.userId)).toEqual(['a', 'b']);
  });

  it('fails the same way for a refusal, a network error, and a bad body', async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => response({}, 403),
      async () => {
        throw new Error('offline');
      },
      async () => response({ nope: true }),
    ];
    for (const c of cases) {
      const result = await fetchMembers('s', c as unknown as typeof fetch);
      expect(result).toEqual(err('members', MEMBERS_LOAD_FAILED_MESSAGE));
    }
  });
});
