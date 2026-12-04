import { describe, expect, it } from 'vitest';
import {
  applyPresenceUpdate,
  removePresence,
  type PresenceTable,
  type PresenceUpdate,
} from './presence';

const presence = (over: Partial<PresenceUpdate> = {}): PresenceUpdate => ({
  userId: 'u1',
  col: 1,
  row: 1,
  direction: 'south',
  status: 'available',
  inPrivateAreaId: '',
  name: 'Casper',
  avatarConfig: '',
  seq: 1,
  ...over,
});

describe('applyPresenceUpdate', () => {
  it('adds a User that has no entry yet', () => {
    const result = applyPresenceUpdate(new Map(), presence());
    expect(result).toMatchObject({ applied: true, added: true });
    expect(result.table.get('u1')).toEqual(presence());
  });

  it('applies an update with a higher seq', () => {
    const first = applyPresenceUpdate(new Map(), presence()).table;
    const result = applyPresenceUpdate(first, presence({ col: 2, seq: 5 }));
    expect(result).toMatchObject({ applied: true, added: false });
    expect(result.table.get('u1')?.col).toBe(2);
  });

  it('discards an older update and keeps the latest applied position (Req 11.9)', () => {
    const latest = applyPresenceUpdate(new Map(), presence({ col: 3, seq: 7 })).table;
    const stale = applyPresenceUpdate(latest, presence({ col: 2, seq: 6 }));
    expect(stale.applied).toBe(false);
    expect(stale.table).toBe(latest);
    expect(stale.table.get('u1')?.col).toBe(3);
  });

  it('does not apply an update with the same seq again', () => {
    const table = applyPresenceUpdate(new Map(), presence({ seq: 4 })).table;
    expect(applyPresenceUpdate(table, presence({ seq: 4 })).applied).toBe(false);
  });

  it('tracks each User separately and never mutates the input table', () => {
    const table: PresenceTable = applyPresenceUpdate(new Map(), presence({ seq: 9 })).table;
    const result = applyPresenceUpdate(table, presence({ userId: 'u2', seq: 2 }));
    expect(result).toMatchObject({ applied: true, added: true });
    expect(table.has('u2')).toBe(false);
    expect(result.table.get('u1')?.seq).toBe(9);
  });
});

describe('removePresence', () => {
  it('removes the entry so a later update counts as newly added', () => {
    const table = applyPresenceUpdate(new Map(), presence({ seq: 3 })).table;
    const removed = removePresence(table, 'u1');
    expect(removed.has('u1')).toBe(false);
    expect(applyPresenceUpdate(removed, presence({ seq: 8 })).added).toBe(true);
  });
});
