import { describe, expect, it } from 'vitest';
import { createEventBus } from './bus';

interface TestEvents {
  ping: { n: number };
  pong: string;
}

describe('createEventBus', () => {
  it('delivers typed payloads only to handlers of that event', () => {
    const bus = createEventBus<TestEvents>();
    const pings: number[] = [];
    const pongs: string[] = [];
    bus.on('ping', (p) => pings.push(p.n));
    bus.on('pong', (s) => pongs.push(s));
    bus.emit('ping', { n: 1 });
    bus.emit('pong', 'a');
    expect(pings).toEqual([1]);
    expect(pongs).toEqual(['a']);
  });

  it('stops delivery after unsubscribe and off', () => {
    const bus = createEventBus<TestEvents>();
    const seen: number[] = [];
    const handler = (p: { n: number }) => seen.push(p.n);
    const unsubscribe = bus.on('ping', handler);
    bus.emit('ping', { n: 1 });
    unsubscribe();
    bus.emit('ping', { n: 2 });
    bus.on('ping', handler);
    bus.off('ping', handler);
    bus.emit('ping', { n: 3 });
    expect(seen).toEqual([1]);
    expect(bus.listenerCount('ping')).toBe(0);
  });

  it('runs once handlers a single time', () => {
    const bus = createEventBus<TestEvents>();
    const seen: number[] = [];
    bus.once('ping', (p) => seen.push(p.n));
    bus.emit('ping', { n: 1 });
    bus.emit('ping', { n: 2 });
    expect(seen).toEqual([1]);
  });

  it('dispatches to a snapshot so handlers can unsubscribe during emit', () => {
    const bus = createEventBus<TestEvents>();
    const order: string[] = [];
    const offB = bus.on('ping', () => order.push('b'));
    bus.on('ping', () => {
      order.push('c');
      offB();
    });
    bus.emit('ping', { n: 1 });
    bus.emit('ping', { n: 2 });
    expect(order).toEqual(['b', 'c', 'c']);
  });

  it('isolates a throwing handler from the others', () => {
    const errors: PropertyKey[] = [];
    const bus = createEventBus<TestEvents>({ onHandlerError: (_e, type) => errors.push(type) });
    const seen: number[] = [];
    bus.on('ping', () => {
      throw new Error('boom');
    });
    bus.on('ping', (p) => seen.push(p.n));
    bus.emit('ping', { n: 7 });
    expect(seen).toEqual([7]);
    expect(errors).toEqual(['ping']);
  });

  it('clear removes every handler', () => {
    const bus = createEventBus<TestEvents>();
    bus.on('ping', () => undefined);
    bus.on('pong', () => undefined);
    bus.clear();
    expect(bus.listenerCount('ping') + bus.listenerCount('pong')).toBe(0);
  });
});
