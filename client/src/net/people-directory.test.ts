import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { PeopleDirectory } from './people-directory';
import type { PresenceUpdate } from './presence';

const presence = (userId: string, over: Partial<PresenceUpdate> = {}): PresenceUpdate => ({
  userId,
  col: 1,
  row: 1,
  direction: 'south',
  status: 'available',
  inPrivateAreaId: '',
  name: userId,
  avatarConfig: '{}',
  seq: 1,
  ...over,
});

describe('PeopleDirectory (Req 22.3)', () => {
  it('adds, updates, and removes Users, and notifies only on shown changes', () => {
    const bus = createEventBus<ClientEvents>();
    const dir = new PeopleDirectory(bus);
    dir.start();
    dir.setAreas([{ name: 'Lobby', type: 'public', col: 0, row: 0, w: 3, h: 3 }]);
    let changes = 0;
    dir.subscribe(() => changes++);
    bus.emit('presence:local', { presence: presence('me'), spawnedAt: null });
    bus.emit('presence:remote', { presence: presence('ada'), added: true, spawnedAt: null });
    expect(changes).toBe(2);
    // Moving within the Lobby changes nothing shown.
    bus.emit('presence:remote', {
      presence: presence('ada', { col: 2, row: 2, seq: 2 }),
      added: false,
      spawnedAt: null,
    });
    bus.emit('movement:step', {
      from: { col: 1, row: 1 },
      to: { col: 2, row: 1 },
      direction: 'east',
      at: 0,
    });
    expect(changes).toBe(2);
    // Leaving the Lobby, or a new Status, does.
    bus.emit('presence:remote', {
      presence: presence('ada', { col: 5, row: 5, seq: 3 }),
      added: false,
      spawnedAt: null,
    });
    bus.emit('presence:remote', {
      presence: presence('ada', { col: 5, row: 5, status: 'busy', seq: 4 }),
      added: false,
      spawnedAt: null,
    });
    bus.emit('movement:step', {
      from: { col: 2, row: 1 },
      to: { col: 3, row: 1 },
      direction: 'east',
      at: 0,
    });
    expect(changes).toBe(5);
    expect(dir.getSnapshot().remotes.get('ada')?.status).toBe('busy');
    expect(dir.getSnapshot().local?.col).toBe(3);
    bus.emit('presence:removed', { userId: 'ada' });
    expect(dir.getSnapshot().remotes.size).toBe(0);
    expect(changes).toBe(6);
  });
});
