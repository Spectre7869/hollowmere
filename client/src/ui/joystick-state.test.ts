import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents, type JoystickKey } from '../bus';
import {
  floatingBase,
  JOYSTICK_DEAD_ZONE,
  JoystickDriver,
  joystickKey,
  knobOffset,
} from './joystick-state';

describe('joystickKey (Req 57.3)', () => {
  it('holds no key inside the 25% dead zone', () => {
    expect(JOYSTICK_DEAD_ZONE).toBe(0.25);
    expect(joystickKey(0, 0, 56)).toBeNull();
    expect(joystickKey(13, 0, 56)).toBeNull();
    expect(joystickKey(0, -13.9, 56)).toBeNull();
    expect(joystickKey(14, 0, 56)).toBe('ArrowRight');
  });

  it('picks the one arrow key nearest the drag, with y growing downward', () => {
    expect(joystickKey(40, 5, 56)).toBe('ArrowRight');
    expect(joystickKey(-40, -5, 56)).toBe('ArrowLeft');
    expect(joystickKey(5, -40, 56)).toBe('ArrowUp');
    expect(joystickKey(-5, 40, 56)).toBe('ArrowDown');
    // An exact diagonal still gives one key: horizontal wins.
    expect(joystickKey(30, 30, 56)).toBe('ArrowRight');
    expect(joystickKey(-30, -30, 56)).toBe('ArrowLeft');
  });

  it('holds a key for a drag past the edge of the base', () => {
    expect(joystickKey(0, 500, 56)).toBe('ArrowDown');
  });

  it('holds nothing for a broken radius or drag', () => {
    expect(joystickKey(40, 0, 0)).toBeNull();
    expect(joystickKey(40, 0, Number.NaN)).toBeNull();
    expect(joystickKey(Number.NaN, 0, 56)).toBeNull();
  });
});

describe('knobOffset', () => {
  it('follows the drag inside the base and clamps to the radius outside it', () => {
    expect(knobOffset(10, -20, 56)).toEqual({ x: 10, y: -20 });
    const out = knobOffset(300, 400, 50);
    expect(out.x).toBeCloseTo(30);
    expect(out.y).toBeCloseTo(40);
    expect(knobOffset(Number.NaN, 0, 50)).toEqual({ x: 0, y: 0 });
  });
});

describe('JoystickDriver (Req 57.3, 57.4)', () => {
  const record = () => {
    const calls: [JoystickKey, boolean][] = [];
    return { calls, driver: new JoystickDriver((key, pressed) => calls.push([key, pressed])) };
  };

  it('presses a key once while the drag stays in its direction', () => {
    const { calls, driver } = record();
    driver.move(30, 0, 56);
    driver.move(45, 3, 56);
    expect(calls).toEqual([['ArrowRight', true]]);
    expect(driver.heldKey).toBe('ArrowRight');
  });

  it('releases the old key before pressing the new one on a direction change', () => {
    const { calls, driver } = record();
    driver.move(30, 0, 56);
    driver.move(0, -30, 56);
    expect(calls).toEqual([
      ['ArrowRight', true],
      ['ArrowRight', false],
      ['ArrowUp', true],
    ]);
  });

  it('releases the key when the drag returns to the dead zone or ends', () => {
    const { calls, driver } = record();
    driver.move(-30, 0, 56);
    driver.move(2, 2, 56);
    driver.move(0, 30, 56);
    driver.release();
    driver.release();
    expect(calls).toEqual([
      ['ArrowLeft', true],
      ['ArrowLeft', false],
      ['ArrowDown', true],
      ['ArrowDown', false],
    ]);
    expect(driver.heldKey).toBeNull();
  });

  it('drives the same movement:key events the World_Renderer passes to keyDown and keyUp', () => {
    const bus = createEventBus<ClientEvents>();
    const seen: ClientEvents['movement:key'][] = [];
    bus.on('movement:key', (e) => seen.push(e));
    const driver = new JoystickDriver((key, pressed) => bus.emit('movement:key', { key, pressed }));
    driver.move(0, 40, 56);
    driver.release();
    expect(seen).toEqual([
      { key: 'ArrowDown', pressed: true },
      { key: 'ArrowDown', pressed: false },
    ]);
  });
});

describe('floatingBase (Req 62.1)', () => {
  it('centers the base under the finger', () => {
    expect(floatingBase(200, 500, 120)).toEqual({ left: 140, top: 440 });
    expect(floatingBase(50.4, 60.6, 96)).toEqual({ left: 2, top: 13 });
  });
});
