import { describe, expect, it } from 'vitest';
import type { MemberListItem } from '@hollowmere/shared';
import {
  confirmQuestion,
  displayNameOf,
  nextConfirm,
  splitMembers,
  UNNAMED_VISITOR,
} from './members-view';

const m = (userId: string, over: Partial<MemberListItem> = {}): MemberListItem => ({
  userId,
  displayName: userId,
  role: 'MEMBER',
  banned: false,
  online: true,
  deskId: null,
  ...over,
});

describe('members-view (Req 36.4)', () => {
  it('sorts by Role rank then name, and shows "Unnamed visitor" for blank names', () => {
    const { members } = splitMembers([
      m('1', { displayName: 'zed', role: 'GUEST' }),
      m('2', { displayName: 'bea', role: 'MEMBER' }),
      m('3', { displayName: null, role: 'MEMBER' }),
      m('4', { displayName: 'Ann', role: 'MEMBER' }),
      m('5', { displayName: 'Own', role: 'OWNER' }),
      m('6', { displayName: 'Ada', role: 'ADMIN' }),
    ]);
    expect(members.map((x) => x.userId)).toEqual(['5', '6', '4', '2', '3', '1']);
    expect(displayNameOf(m('3', { displayName: null }))).toBe(UNNAMED_VISITOR);
    expect(displayNameOf(m('3', { displayName: '   ' }))).toBe(UNNAMED_VISITOR);
  });

  it('puts banned members in their own section', () => {
    const { members, banned } = splitMembers([m('a'), m('b', { banned: true })]);
    expect(members.map((x) => x.userId)).toEqual(['a']);
    expect(banned.map((x) => x.userId)).toEqual(['b']);
  });

  it('confirm state holds one pending row; cancel and done clear it', () => {
    expect(nextConfirm({ type: 'ask', userId: 'a', kind: 'kick' })).toEqual({
      userId: 'a',
      kind: 'kick',
    });
    expect(nextConfirm({ type: 'cancel' })).toBeNull();
    expect(nextConfirm({ type: 'done' })).toBeNull();
    expect(confirmQuestion('ban', 'Ada')).toContain('Ban Ada');
  });
});
