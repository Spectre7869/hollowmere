import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { initialChatState, reduceChat } from '../chat/chat-state';
import { ChatPanelView } from '../chat/ChatPanel';
import { offlineAvatarAssets } from '../avatar/test-catalog';
import { HauntedPanel } from './HauntedPanel';
import { PeoplePanelView } from './PeoplePanel';
import { WaxSealButton } from './WaxSealButton';

const seals = (html: string) => html.match(/class="wax-seal-button"/g)?.length ?? 0;
const noop = () => {};

describe('WaxSealButton (Req 31.3)', () => {
  it('is enabled with no aria-disabled by default', () => {
    const html = renderToStaticMarkup(<WaxSealButton>Join</WaxSealButton>);
    expect(html).not.toContain('disabled');
    expect(html).toContain('type="button"');
  });

  it('marks a disabled seal with both disabled and aria-disabled="true"', () => {
    const html = renderToStaticMarkup(<WaxSealButton disabled>Join</WaxSealButton>);
    expect(html).toMatch(/\sdisabled=""/);
    expect(html).toContain('aria-disabled="true"');
  });
});

describe('HauntedPanel', () => {
  it('is a labelled region with a heading and four corner ornaments', () => {
    const html = renderToStaticMarkup(
      <HauntedPanel title="Chat" titleId="t">
        <p>body</p>
      </HauntedPanel>,
    );
    expect(html).toContain('aria-labelledby="t"');
    expect(html).toContain('<h1 id="t"');
    expect(html.match(/haunted-panel__corner /g)).toHaveLength(4);
  });
});

describe('at most one wax-seal button per panel (Req 27.9)', () => {
  it('Chat_Panel has exactly one (Send)', () => {
    const chat = reduceChat(initialChatState('me'), { type: 'open' });
    const html = renderToStaticMarkup(
      <ChatPanelView
        chat={chat}
        people={new Map()}
        avatar={offlineAvatarAssets()}
        timeZone="UTC"
        onSelectTab={noop}
        onSelectPeer={noop}
        onDraft={noop}
        onSend={noop}
        onRetryHistory={noop}
        onClose={noop}
      />,
    );
    expect(seals(html)).toBe(1);
  });

  it('People_Panel has none, only secondary buttons', () => {
    const html = renderToStaticMarkup(
      <PeoplePanelView
        rows={[]}
        avatar={null}
        locatingId={null}
        followingId={null}
        onLocate={vi.fn()}
        onStopLocate={vi.fn()}
        onFollow={vi.fn()}
        onStopFollow={vi.fn()}
        onMessage={vi.fn()}
        onWave={vi.fn()}
        onRing={vi.fn()}
        onKnock={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(seals(html)).toBe(0);
  });
});
