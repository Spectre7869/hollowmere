import { describe, expect, it } from 'vitest';
import type { Area } from '@hollowmere/shared';
import { NO_AREA_LABEL, peopleRows, type PersonEntry } from './people-panel-state';

const areas: Area[] = [
  { name: 'Lobby', type: 'public', col: 0, row: 0, w: 4, h: 4 },
  { name: 'The Library', type: 'private', col: 6, row: 0, w: 3, h: 3 },
];
const person = (userId: string, over: Partial<PersonEntry> = {}): PersonEntry => ({
  userId,
  name: userId,
  avatarConfig: '{}',
  status: 'available',
  col: 1,
  row: 1,
  inPrivateAreaId: '',
  ...over,
});
const map = (...entries: PersonEntry[]) => new Map(entries.map((e) => [e.userId, e]));

describe('peopleRows (Req 21.4, 22.1)', () => {
  it('puts the local User first, then others by name with the id as tiebreak', () => {
    const rows = peopleRows(
      person('me', { name: 'Zed' }),
      map(
        person('u3', { name: 'Cy' }),
        person('u2', { name: 'Bo' }),
        person('u1', { name: 'Ada' }),
        person('u4', { name: 'Bo' }),
      ),
      areas,
    );
    expect(rows.map((r) => r.userId)).toEqual(['me', 'u1', 'u2', 'u4', 'u3']);
    expect(rows.map((r) => r.isLocal)).toEqual([true, false, false, false, false]);
  });

  it('shows the haunted Status label and icon', () => {
    const rows = peopleRows(
      null,
      map(
        person('a', { status: 'busy' }),
        person('b', { status: 'away' }),
        person('c', { status: 'dnd' }),
        person('d'),
      ),
      areas,
    );
    expect(rows.map((r) => r.statusLabel)).toEqual([
      'In a trance',
      'Wandering the halls',
      'Sealed in a coffin',
      'Available',
    ]);
    expect(rows[0]!.statusIcon).toBe('icons/status-busy.png');
  });

  it('names the containing Area, or the no-Area label outside every Area', () => {
    const rows = peopleRows(
      null,
      map(
        person('a', { col: 2, row: 3 }),
        person('b', { col: 7, row: 1 }),
        person('c', { col: 5, row: 1 }),
      ),
      areas,
    );
    expect(rows.map((r) => r.areaLabel)).toEqual(['Lobby', 'The Library', NO_AREA_LABEL]);
  });

  it('falls back to the server Private_Area id before the Map has loaded', () => {
    const rows = peopleRows(null, map(person('a', { inPrivateAreaId: 'The Library' })), []);
    expect(rows[0]!.areaLabel).toBe('The Library');
  });
});

describe('peopleRows Knock (Req 22.2, 45.7)', () => {
  const others = map(
    person('lib', { col: 7, row: 1 }), // inside The Library (private)
    person('lob', { col: 2, row: 2 }), // in the Lobby (public)
    person('out', { col: 5, row: 1 }), // outside every Area
  );
  const knockOf = (rows: ReturnType<typeof peopleRows>) =>
    Object.fromEntries(rows.map((r) => [r.userId, r.knockAreaId]));

  it('offers Knock only on Users in a Private_Area the local Avatar is not in', () => {
    const rows = peopleRows(person('me', { col: 1, row: 1 }), others, areas);
    expect(knockOf(rows)).toEqual({ me: null, lib: 'The Library', lob: null, out: null });
  });

  it('offers no Knock when the local Avatar is in the same Private_Area', () => {
    const rows = peopleRows(person('me', { col: 6, row: 0 }), others, areas);
    expect(knockOf(rows)).toEqual({ me: null, lib: null, lob: null, out: null });
  });

  it('uses the server Private_Area ids before the Map has loaded', () => {
    const rows = peopleRows(
      person('me'),
      map(person('lib', { inPrivateAreaId: 'The Library' })),
      [],
    );
    expect(knockOf(rows)).toEqual({ me: null, lib: 'The Library' });
  });
});
