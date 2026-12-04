import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import type { PresenceUpdate } from './presence';
import { RemotePeople } from './remote-people';

const presence = (userId: string, over: Partial<PresenceUpdate> = {}): PresenceUpdate => ({
  userId,
  col: 1,
  row: 1,
  direction: 'south',
  status: 'available',
  inPrivateAreaId: '',
  name: userId.toUpperCase(),
  avatarConfig: '{}',
  seq: 1,
  ...over,
});

describe('RemotePeople', () => {
  it('tracks names and looks, ignoring movement, until the Presence is removed', () => {
    const bus = createEventBus<ClientEvents>();
    const people = new RemotePeople(bus);
    people.start();
    let changes = 0;
    people.subscribe(() => changes++);
    const emit = (p: PresenceUpdate) =>
      bus.emit('presence:remote', { presence: p, added: false, spawnedAt: null });

    emit(presence('a'));
    expect(people.getSnapshot().get('a')).toEqual({ name: 'A', avatarConfig: '{}' });
    const before = people.getSnapshot();
    emit(presence('a', { col: 5, seq: 2 }));
    expect(people.getSnapshot()).toBe(before);
    emit(presence('a', { name: 'Ada', seq: 3 }));
    expect(people.getSnapshot().get('a')?.name).toBe('Ada');
    bus.emit('presence:removed', { userId: 'a' });
    expect(people.getSnapshot().has('a')).toBe(false);
    expect(changes).toBe(3);

    people.stop();
    emit(presence('b'));
    expect(people.getSnapshot().size).toBe(0);
  });
});
