import { describe, expect, it, vi } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { SpaceNameStore } from './space-name-store';

describe('SpaceNameStore (Req 40.1)', () => {
  it('starts unknown, takes the seeded join name, and follows space:renamed', () => {
    const bus = createEventBus<ClientEvents>();
    const store = new SpaceNameStore();
    const listener = vi.fn();
    expect(store.getSnapshot()).toBeNull();
    store.subscribe(listener);
    store.attach(bus);

    store.setName('Hollowmere Office');
    expect(store.getSnapshot()).toBe('Hollowmere Office');
    bus.emit('space:renamed', { name: 'Haunted HQ' });
    expect(store.getSnapshot()).toBe('Haunted HQ');
    expect(listener).toHaveBeenCalledTimes(2);

    // The same name again, or a blank one, changes nothing.
    bus.emit('space:renamed', { name: 'Haunted HQ' });
    bus.emit('space:renamed', { name: '   ' });
    expect(store.getSnapshot()).toBe('Haunted HQ');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('stops following the bus after detach', () => {
    const bus = createEventBus<ClientEvents>();
    const store = new SpaceNameStore();
    const detach = store.attach(bus);
    detach();
    bus.emit('space:renamed', { name: 'Ignored' });
    expect(store.getSnapshot()).toBeNull();
  });
});
