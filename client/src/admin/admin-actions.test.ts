import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { AdminActions, ADMIN_NO_ANSWER_MESSAGE, type AdminTimers } from './admin-actions';

/** Timers the test fires by hand. */
function manualTimers() {
  const pending = new Map<number, () => void>();
  let next = 1;
  const timers: AdminTimers = {
    setTimeout: (fn) => {
      pending.set(next, fn);
      return next++;
    },
    clearTimeout: (handle) => {
      pending.delete(handle as number);
    },
  };
  return { timers, fireAll: () => [...pending.values()].forEach((fn) => fn()), pending };
}

function setup() {
  const bus = createEventBus<ClientEvents>();
  const sent: Array<ClientEvents['admin:send']> = [];
  bus.on('admin:send', (e) => sent.push(e));
  const clock = manualTimers();
  const actions = new AdminActions(bus, { timers: clock.timers });
  actions.attach();
  return { bus, sent, actions, clock };
}

describe('AdminActions (Req 37, 38, 39)', () => {
  it('sends role, kick, ban, and unban with their payloads', () => {
    const { sent, actions } = setup();
    void actions.changeRole('u1', 'ADMIN');
    void actions.kick('u2');
    void actions.ban('u3');
    void actions.unban('u4');
    expect(sent).toEqual([
      { type: 'admin:role', payload: { userId: 'u1', role: 'ADMIN' } },
      { type: 'admin:kick', payload: { userId: 'u2' } },
      { type: 'admin:ban', payload: { userId: 'u3' } },
      { type: 'admin:unban', payload: { userId: 'u4' } },
    ]);
  });

  it('resolves ok on admin:result for the same action', async () => {
    const { bus, actions, clock } = setup();
    const pending = actions.kick('u2');
    bus.emit('admin:result', { action: 'admin:kick', ok: true });
    const result = await pending;
    expect(result).toEqual({ ok: true, value: { action: 'admin:kick', ok: true } });
    expect(clock.pending.size).toBe(0);
  });

  it('resolves with the server message on action:denied', async () => {
    const { bus, actions } = setup();
    const pending = actions.ban('u3');
    bus.emit('action:denied', {
      action: 'admin:ban',
      reason: 'forbidden',
      message: 'Nope.',
      field: 'permission',
    });
    expect(await pending).toEqual({
      ok: false,
      error: { field: 'permission', message: 'Nope.' },
    });
  });

  it('ignores answers for other actions, and fails with a no-answer message on timeout', async () => {
    const { bus, actions, clock } = setup();
    const pending = actions.unban('u4');
    bus.emit('admin:result', { action: 'admin:kick', ok: true });
    clock.fireAll();
    expect(await pending).toEqual({
      ok: false,
      error: { field: 'timeout', message: ADMIN_NO_ANSWER_MESSAGE },
    });
  });

  it('matches two requests of one action in send order', async () => {
    const { bus, actions } = setup();
    const first = actions.kick('a');
    const second = actions.kick('b');
    bus.emit('action:denied', { action: 'admin:kick', reason: 'forbidden', message: 'no' });
    bus.emit('admin:result', { action: 'admin:kick', ok: true });
    expect((await first).ok).toBe(false);
    expect((await second).ok).toBe(true);
  });
});
