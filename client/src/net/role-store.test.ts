import { describe, expect, it, vi } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { RoleStore } from './role-store';

describe('RoleStore (Req 35.8, 35.10)', () => {
  it('holds no Role and no Permission until the server sends one', () => {
    const store = new RoleStore();
    expect(store.getSnapshot()).toBeNull();
    expect(store.hasPermission('chat.send')).toBe(false);
  });

  it('follows role:changed from the bus and notifies subscribers once per change', () => {
    const bus = createEventBus<ClientEvents>();
    const store = new RoleStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.attach(bus);

    bus.emit('role:changed', { role: 'GUEST' });
    expect(store.getSnapshot()).toBe('GUEST');
    expect(listener).toHaveBeenCalledTimes(1);

    bus.emit('role:changed', { role: 'GUEST' });
    expect(listener).toHaveBeenCalledTimes(1);

    bus.emit('role:changed', { role: 'ADMIN' });
    expect(store.getSnapshot()).toBe('ADMIN');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('answers hasPermission through the shared permission table', () => {
    const store = new RoleStore();
    store.setRole('GUEST');
    expect(store.hasPermission('chat.send')).toBe(true);
    expect(store.hasPermission('members.moderate')).toBe(false);
    store.setRole('ADMIN');
    expect(store.hasPermission('members.moderate')).toBe(true);
    store.setRole(null);
    expect(store.hasPermission('chat.send')).toBe(false);
  });

  it('stops notifying after unsubscribe, and stops following the bus after detach', () => {
    const bus = createEventBus<ClientEvents>();
    const store = new RoleStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const detach = store.attach(bus);
    unsubscribe();
    bus.emit('role:changed', { role: 'MEMBER' });
    expect(listener).not.toHaveBeenCalled();
    detach();
    bus.emit('role:changed', { role: 'OWNER' });
    expect(store.getSnapshot()).toBe('MEMBER');
  });
});
