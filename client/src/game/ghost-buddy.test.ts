import { describe, expect, it } from 'vitest';
import type { CandyHuntSnapshot } from '../candy/candy-hunt';
import {
  BUDDY_BOB_MS,
  buddyBehind,
  buddyBob,
  buddyPosition,
  buddyUnlocked,
  buddyVisible,
} from './ghost-buddy';

const hunt = (found: string[]): CandyHuntSnapshot => ({
  spots: [
    { areaName: 'Lobby', tile: { col: 1, row: 1 } },
    { areaName: 'Lounge', tile: { col: 5, row: 1 } },
  ],
  found: new Set(found),
  bonus: 0,
});

describe('ghost buddy (Req 61.5, 61.6)', () => {
  it('unlocks only once every candy is found', () => {
    expect(buddyUnlocked(hunt([]))).toBe(false);
    expect(buddyUnlocked(hunt(['Lobby']))).toBe(false);
    expect(buddyUnlocked(hunt(['Lobby', 'Lounge']))).toBe(true);
    expect(buddyUnlocked({ spots: [], found: new Set(), bonus: 0 })).toBe(false);
  });

  it('shows only while unlocked and switched on', () => {
    expect(buddyVisible(true, 'on')).toBe(true);
    expect(buddyVisible(true, 'off')).toBe(false);
    expect(buddyVisible(false, 'on')).toBe(false);
  });

  it('floats one Tile behind the Avatar, opposite its facing', () => {
    expect(buddyBehind('south')).toEqual({ dc: 0, dr: -1 });
    expect(buddyBehind('north')).toEqual({ dc: 0, dr: 1 });
    expect(buddyBehind('east')).toEqual({ dc: -1, dr: 0 });
    expect(buddyBehind('west')).toEqual({ dc: 1, dr: 0 });
    // Centered on the Tile behind: (32 - 16) / 2 = 8 px in.
    expect(buddyPosition(320, 320, 'east', 0, true)).toEqual({ x: 288 + 8, y: 320 + 8 });
    expect(buddyPosition(320, 320, 'south', 0, true)).toEqual({ x: 320 + 8, y: 288 + 8 });
  });

  it('bobs by up to 2 px, and not at all in Lights_On_Mode', () => {
    const bobs = Array.from({ length: 16 }, (_, i) => buddyBob((i * BUDDY_BOB_MS) / 16, false));
    expect(Math.max(...bobs)).toBe(2);
    expect(Math.min(...bobs)).toBe(-2);
    for (let t = 0; t < BUDDY_BOB_MS; t += 100) expect(buddyBob(t, true)).toBe(0);
  });
});
