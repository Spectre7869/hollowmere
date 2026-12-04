import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SPACE_NAME_RULE_MESSAGE } from '@hollowmere/shared';
import {
  COPIED_TEXT,
  COPY_BLOCKED_HINT,
  INITIAL_SETTINGS,
  ROTATE_CONFIRM_TEXT,
  type SpaceSettingsSnapshot,
} from '../admin/space-settings';
import { SpaceSettingsView } from './SpaceSettingsBlock';

const LINK = 'https://hm.example/s/code';

const render = (over: Partial<SpaceSettingsSnapshot> = {}) =>
  renderToStaticMarkup(
    <SpaceSettingsView
      snapshot={{
        ...INITIAL_SETTINGS,
        load: 'ready',
        draft: 'Hollowmere Office',
        inviteLink: LINK,
        ...over,
      }}
      onRetry={vi.fn()}
      onDraft={vi.fn()}
      onRename={vi.fn()}
      onCopy={vi.fn()}
      onAskRotate={vi.fn()}
      onCancelRotate={vi.fn()}
      onConfirmRotate={vi.fn()}
    />,
  );

describe('SpaceSettingsView (Req 40.7, 40.8)', () => {
  it('shows the name, the read-only absolute link, Copy, and one wax seal', () => {
    const html = render();
    expect(html).toContain('value="Hollowmere Office"');
    const linkInput = /<input[^>]*space-settings__link[^>]*>/.exec(html)?.[0] ?? '';
    expect(linkInput).toMatch(/readonly=""/i);
    expect(linkInput).toContain(`value="${LINK}"`);
    expect(html).toContain('data-action="copy-link"');
    expect(html).toContain('>Copy<');
    expect(html.match(/wax-seal-button"/g)).toHaveLength(1);
    expect(html).toContain('data-action="rotate-invite"');
    expect(html).not.toContain('data-confirm="rotate"');
  });

  it('shows Copied, or the manual-copy hint when the clipboard is blocked', () => {
    expect(render({ copy: 'copied' })).toContain(`>${COPIED_TEXT}<`);
    const blocked = render({ copy: 'blocked' });
    expect(blocked).toContain(COPY_BLOCKED_HINT);
    expect(blocked).not.toContain(`>${COPIED_TEXT}<`);
  });

  it('shows the 1-to-64 rule message under the name field', () => {
    const html = render({ draft: '', nameError: SPACE_NAME_RULE_MESSAGE });
    expect(html).toContain(SPACE_NAME_RULE_MESSAGE);
    expect(html).toContain('aria-invalid="true"');
  });

  it('shows the confirm step stating the old link stops working', () => {
    const html = render({ confirmingRotate: true });
    expect(html).toContain('data-confirm="rotate"');
    expect(html).toContain(ROTATE_CONFIRM_TEXT);
    expect(ROTATE_CONFIRM_TEXT).toMatch(/old link stops working/);
    expect(html).toContain('data-action="confirm-rotate"');
    expect(html).not.toContain('data-action="rotate-invite"');
  });

  it('shows a retry on a load failure and no fields', () => {
    const html = render({ load: 'error', loadMessage: 'Could not load.' });
    expect(html).toContain('Could not load.');
    expect(html).toContain('data-action="settings-retry"');
    expect(html).not.toContain('data-action="copy-link"');
  });
});
