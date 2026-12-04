import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MemberListItem, SpaceRole } from '@hollowmere/shared';
import type { MembersSnapshot } from '../admin/members-store';
import { MEMBERS_LOAD_FAILED_MESSAGE } from '../admin/members-api';
import { canShowMembersControl } from '../admin/role-menu';
import { MembersPanelView, type MembersPanelViewProps } from './MembersPanel';

const member = (userId: string, over: Partial<MemberListItem> = {}): MemberListItem => ({
  userId,
  displayName: userId,
  role: 'MEMBER',
  banned: false,
  online: true,
  deskId: null,
  ...over,
});

const ready = (members: MemberListItem[]): MembersSnapshot => ({
  status: 'ready',
  members,
  message: null,
});

const LIST = [
  member('owner', { displayName: 'Olive', role: 'OWNER' }),
  member('admin', { displayName: 'Ada', role: 'ADMIN' }),
  member('mem', { displayName: 'Max', role: 'MEMBER', online: false }),
  member('guest', { displayName: null, role: 'GUEST' }),
  member('bad', { displayName: 'Bram', role: 'MEMBER', banned: true, online: false }),
];

const props = (
  localRole: SpaceRole | null,
  localUserId: string,
  over: Partial<MembersPanelViewProps> = {},
): MembersPanelViewProps => ({
  snapshot: ready(LIST),
  localRole,
  localUserId,
  confirm: null,
  busyUserId: null,
  actionMessage: null,
  onRetry: vi.fn(),
  onClose: vi.fn(),
  onChangeRole: vi.fn(),
  onAskConfirm: vi.fn(),
  onCancelConfirm: vi.fn(),
  onConfirm: vi.fn(),
  onUnban: vi.fn(),
  ...over,
});

const render = (p: MembersPanelViewProps) => renderToStaticMarkup(<MembersPanelView {...p} />);

describe('MembersPanelView (Req 36.3, 36.4, 36.6)', () => {
  it('lists name, role, and online state, ordered by rank, with "Unnamed visitor"', () => {
    const html = render(props('OWNER', 'owner'));
    const names = [...html.matchAll(/members-row__name">([^<]*)/g)].map((x) => x[1]);
    expect(names).toEqual(['Olive', 'Ada', 'Max', 'Unnamed visitor', 'Bram']);
    expect(html).toContain('(you)');
    expect(html).toContain('data-online="false"');
    expect(html).toContain('Offline');
  });

  it('shows the Owner every action except on the local and Owner rows', () => {
    const html = render(props('OWNER', 'owner'));
    for (const label of [
      'Kick Ada',
      'Ban Ada',
      'Ban Max',
      'Kick Unnamed visitor',
      'Ban Unnamed visitor',
    ]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(html).toContain('aria-label="Role of Ada"');
    expect(html).not.toContain('Role of Olive');
    expect(html).not.toContain('Kick Olive');
    // An offline member can be banned but not kicked (Req 38.5).
    expect(html).not.toContain('aria-label="Kick Max"');
  });

  it('shows an Admin actions on Member and Guest rows only', () => {
    const html = render(props('ADMIN', 'admin'));
    expect(html).toContain('aria-label="Ban Max"');
    expect(html).toContain('aria-label="Role of Max"');
    expect(html).not.toContain('Ban Ada');
    expect(html).not.toContain('Ban Olive');
    expect(html).not.toContain('Role of Olive');
  });

  it('gives a Member no actions, and gates the control by Role and mode', () => {
    const html = render(props('MEMBER', 'mem'));
    expect(html).not.toContain('data-action="kick"');
    expect(html).not.toContain('data-action="ban"');
    expect(html).not.toContain('<select');
    expect(canShowMembersControl('MEMBER', 'full')).toBe(false);
    expect(canShowMembersControl('ADMIN', 'full')).toBe(true);
    expect(canShowMembersControl('OWNER', 'basic')).toBe(false);
  });
});

describe('MembersPanelView banned section and confirm step (Req 37.1, 38.1, 39.8)', () => {
  it('lists banned members under Banned with Unban, and no Kick or Ban', () => {
    const html = render(props('ADMIN', 'admin'));
    const banned = html.slice(html.indexOf('members-banned'));
    expect(banned).toContain('Banned');
    expect(banned).toContain('Bram');
    expect(banned).toContain('aria-label="Unban Bram"');
    expect(banned).not.toContain('aria-label="Kick Bram"');
    expect(banned).not.toContain('aria-label="Ban Bram"');
    expect(html.slice(0, html.indexOf('members-banned'))).not.toContain('Bram');
  });

  it('omits the Banned section when nobody is banned', () => {
    const html = render(props('ADMIN', 'admin', { snapshot: ready([member('a')]) }));
    expect(html).not.toContain('members-banned');
  });

  it('shows no confirm step until Kick or Ban is asked, then names the member', () => {
    expect(render(props('ADMIN', 'admin'))).not.toContain('members-row__confirm"');
    const kick = render(props('ADMIN', 'admin', { confirm: { userId: 'mem', kind: 'kick' } }));
    expect(kick).toContain('data-confirm="kick"');
    expect(kick).toContain('Kick Max?');
    expect(kick).toContain('data-action="confirm-kick"');
    const ban = render(props('ADMIN', 'admin', { confirm: { userId: 'guest', kind: 'ban' } }));
    expect(ban).toContain('data-confirm="ban"');
    expect(ban).toContain('data-action="confirm-ban"');
    expect(ban).toContain('Ban Unnamed visitor?');
  });

  it('shows the retry message on a load failure, and a settings slot only when filled', () => {
    const error = render(
      props('OWNER', 'owner', {
        snapshot: { status: 'error', members: [], message: MEMBERS_LOAD_FAILED_MESSAGE },
      }),
    );
    expect(error).toContain(MEMBERS_LOAD_FAILED_MESSAGE);
    expect(error).toContain('data-action="retry"');
    expect(error).not.toContain('data-slot="settings"');
    const slot = render(props('OWNER', 'owner', { settings: <p>settings go here</p> }));
    expect(slot).toContain('data-slot="settings"');
    expect(slot).toContain('settings go here');
  });
});

describe('Members panel header (Req 60.4)', () => {
  it('has a "✕" close button in its header instead of a Close button', () => {
    const html = render(props('OWNER', 'owner'));
    expect(html).toContain('class="panel-header"');
    expect(html).toContain('aria-label="Close Members"');
    expect(html).not.toContain('>Close</button>');
  });
});
