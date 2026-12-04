import { describe, expect, it } from 'vitest';
import { createOnlineRegistry } from './online-registry';

describe('createOnlineRegistry', () => {
  it('tracks Users per Space', () => {
    const registry = createOnlineRegistry();
    registry.add('s1', 'u1');
    registry.add('s1', 'u2');
    registry.add('s2', 'u1');
    expect(registry.isOnline('s1', 'u1')).toBe(true);
    expect(registry.isOnline('s2', 'u2')).toBe(false);
    expect([...registry.online('s1')].sort()).toEqual(['u1', 'u2']);
    registry.remove('s1', 'u1');
    expect(registry.isOnline('s1', 'u1')).toBe(false);
    expect(registry.isOnline('s2', 'u1')).toBe(true);
  });

  it('ignores a duplicate add and a remove of an unknown User', () => {
    const registry = createOnlineRegistry();
    registry.add('s1', 'u1');
    registry.add('s1', 'u1');
    registry.remove('s1', 'nobody');
    registry.remove('nowhere', 'u1');
    expect([...registry.online('s1')]).toEqual(['u1']);
  });

  it('returns a copy of the online set', () => {
    const registry = createOnlineRegistry();
    registry.add('s1', 'u1');
    (registry.online('s1') as Set<string>).add('u2');
    expect(registry.isOnline('s1', 'u2')).toBe(false);
    expect(registry.online('empty').size).toBe(0);
  });
});
