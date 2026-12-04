import { describe, expect, it } from 'vitest';
import {
  EMPTY_HELD_KEYS,
  directionForKey,
  pressKey,
  releaseKey,
  resolveDirection,
  toMovementKey,
  type HeldKeys,
} from './input';

function pressAll(keys: string[], start: HeldKeys = EMPTY_HELD_KEYS): HeldKeys {
  return keys.reduce<HeldKeys>((held, key) => pressKey(held, key), start);
}

describe('directionForKey', () => {
  it('maps Up/W, Down/S, Left/A, Right/D to north/south/west/east', () => {
    expect(directionForKey('ArrowUp')).toBe('north');
    expect(directionForKey('w')).toBe('north');
    expect(directionForKey('ArrowDown')).toBe('south');
    expect(directionForKey('s')).toBe('south');
    expect(directionForKey('ArrowLeft')).toBe('west');
    expect(directionForKey('a')).toBe('west');
    expect(directionForKey('ArrowRight')).toBe('east');
    expect(directionForKey('d')).toBe('east');
  });

  it('accepts KeyboardEvent.code values and uppercase letters', () => {
    expect(directionForKey('KeyW')).toBe('north');
    expect(directionForKey('W')).toBe('north');
    expect(directionForKey('KeyD')).toBe('east');
  });

  it('returns null for non-movement keys', () => {
    for (const key of ['x', 'Enter', 'Escape', ' ', '', 'toString', 'KeyX']) {
      expect(directionForKey(key)).toBeNull();
    }
  });
});

describe('held-key stack', () => {
  it('resolves to null when nothing is held', () => {
    expect(resolveDirection(EMPTY_HELD_KEYS)).toBeNull();
  });

  it('resolves to the most recently pressed key still held', () => {
    const held = pressAll(['w', 'd']);
    expect(resolveDirection(held)).toBe('east');
    expect(resolveDirection(releaseKey(held, 'd'))).toBe('north');
    expect(resolveDirection(releaseKey(held, 'w'))).toBe('east');
  });

  it('falls back through older held keys as newer ones are released', () => {
    let held = pressAll(['ArrowLeft', 'ArrowUp', 'ArrowRight']);
    held = releaseKey(held, 'ArrowRight');
    expect(resolveDirection(held)).toBe('north');
    held = releaseKey(held, 'ArrowUp');
    expect(resolveDirection(held)).toBe('west');
    held = releaseKey(held, 'ArrowLeft');
    expect(resolveDirection(held)).toBeNull();
  });

  it('treats a key auto-repeat as a no-op and keeps press order', () => {
    const held = pressAll(['w', 'd']);
    expect(pressKey(held, 'w')).toBe(held);
    expect(resolveDirection(pressKey(held, 'w'))).toBe('east');
  });

  it('matches a release that differs in case or identifier type from the press', () => {
    const held = pressAll(['w']);
    expect(releaseKey(held, 'W')).toEqual([]);
    expect(releaseKey(held, 'KeyW')).toEqual([]);
    expect(toMovementKey('w')).toBe(toMovementKey('KeyW'));
  });

  it('keeps the direction when two keys share it and one is released', () => {
    const held = pressAll(['w', 'ArrowUp']);
    expect(resolveDirection(releaseKey(held, 'ArrowUp'))).toBe('north');
    expect(resolveDirection(releaseKey(held, 'w'))).toBe('north');
  });

  it('ignores non-movement keys and releases of keys not held', () => {
    const held = pressAll(['a']);
    expect(pressKey(held, 'x')).toBe(held);
    expect(releaseKey(held, 'x')).toBe(held);
    expect(releaseKey(held, 'd')).toBe(held);
  });

  it('never mutates the input state', () => {
    const held = pressAll(['a', 's']);
    const snapshot = [...held];
    pressKey(held, 'd');
    releaseKey(held, 'a');
    expect(held).toEqual(snapshot);
    expect(Object.isFrozen(pressKey(held, 'd'))).toBe(true);
  });
});
