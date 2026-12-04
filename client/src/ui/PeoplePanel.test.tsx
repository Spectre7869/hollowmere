import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PeoplePanelView, type PeoplePanelViewProps } from './PeoplePanel';
import type { PersonRow } from './people-panel-state';

const row = (userId: string, over: Partial<PersonRow> = {}): PersonRow => ({
  userId,
  name: userId,
  avatarConfig: '{}',
  status: 'available',
  statusLabel: 'Available',
  statusIcon: 'icons/status-available.png',
  areaLabel: 'Lobby',
  isLocal: false,
  knockAreaId: null,
  ...over,
});

const props = (over: Partial<PeoplePanelViewProps> = {}): PeoplePanelViewProps => ({
  rows: [],
  avatar: null,
  locatingId: null,
  followingId: null,
  onLocate: vi.fn(),
  onStopLocate: vi.fn(),
  onFollow: vi.fn(),
  onStopFollow: vi.fn(),
  onMessage: vi.fn(),
  onWave: vi.fn(),
  onRing: vi.fn(),
  onKnock: vi.fn(),
  onClose: vi.fn(),
  ...over,
});

describe('PeoplePanelView (Req 22.1, 22.2)', () => {
  it('lists name, Status label, and Area, with actions only on others', () => {
    const html = renderToStaticMarkup(
      <PeoplePanelView
        {...props({
          rows: [
            row('me', { name: 'Mia', isLocal: true }),
            row('ada', { name: 'Ada', statusLabel: 'In a trance', areaLabel: 'The Library' }),
          ],
        })}
      />,
    );
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).toContain('Mia');
    expect(html).toContain('(you)');
    expect(html).toContain('In a trance');
    expect(html).toContain('The Library');
    expect(html.match(/data-action="/g)).toHaveLength(5);
    for (const label of ['Locate Ada', 'Follow Ada', 'Message Ada', 'Wave at Ada', 'Ring Ada']) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(html).not.toContain('Locate Mia');
    expect(html).not.toContain('Wave at Mia');
    expect(html).not.toContain('data-action="knock"');
  });

  it('shows Knock on {Area} only on rows with a knockable Private_Area (Req 45.7)', () => {
    const html = renderToStaticMarkup(
      <PeoplePanelView
        {...props({
          rows: [
            row('me', { name: 'Mia', isLocal: true }),
            row('ada', { name: 'Ada', knockAreaId: 'The Library' }),
            row('bo', { name: 'Bo' }),
          ],
        })}
      />,
    );
    expect(html.match(/data-action="knock"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Knock on The Library"');
    expect(html.match(/data-action="wave"/g)).toHaveLength(2);
    expect(html.match(/data-action="ring"/g)).toHaveLength(2);
  });

  it('shows stop controls for the located and followed User', () => {
    const html = renderToStaticMarkup(
      <PeoplePanelView
        {...props({ rows: [row('ada', { name: 'Ada' })], locatingId: 'ada', followingId: 'ada' })}
      />,
    );
    expect(html).toContain('aria-label="Stop locating Ada"');
    expect(html).toContain('aria-label="Stop following Ada"');
  });
});

describe('People panel header (Req 60.4)', () => {
  it('has a "✕" close button in its header instead of a Close button', () => {
    const html = renderToStaticMarkup(<PeoplePanelView {...props()} />);
    expect(html).toContain('class="panel-header"');
    expect(html).toContain('aria-label="Close People"');
    expect(html).not.toContain('>Close</button>');
  });
});
