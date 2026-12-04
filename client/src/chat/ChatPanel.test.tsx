import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CHAT_BODY_RULE_MESSAGE,
  serializeAvatar,
  type AppNotification,
  type ChatDelivery,
} from '@hollowmere/shared';
import { offlineAvatarAssets } from '../avatar/test-catalog';
import { defaultAvatarConfig } from '../game/avatar-sprites';
import type { RemotePeopleSnapshot } from '../net/remote-people';
import { ChatButtonView, ChatPanelView, NO_MESSAGES_TEXT, CHOOSE_PEER_TEXT } from './ChatPanel';
import { NotificationLettersView } from './NotificationLetters';
import type { PendingAttachment } from './attachments-upload';
import {
  beginSend,
  initialChatState,
  reduceChat,
  type ChatAction,
  type ChatState,
} from './chat-state';

const avatar = offlineAvatarAssets();
const LOOK = serializeAvatar(defaultAvatarConfig(avatar.catalog));
const noop = () => {};

const msg = (over: Partial<ChatDelivery> = {}): ChatDelivery => ({
  id: 'm1',
  channel: 'nearby',
  senderId: 'ada',
  senderName: 'Ada',
  senderAvatarConfig: LOOK,
  recipientId: '',
  body: 'hello',
  createdAt: Date.UTC(2026, 9, 31, 21, 30),
  ...over,
});

const people: RemotePeopleSnapshot = new Map([
  ['ada', { name: 'Ada', avatarConfig: LOOK }],
  ['bo', { name: 'Bo', avatarConfig: LOOK }],
]);

const state = (actions: ChatAction[]): ChatState =>
  actions.reduce(reduceChat, reduceChat(initialChatState('me'), { type: 'open' }));

const render = (chat: ChatState) =>
  renderToStaticMarkup(
    <ChatPanelView
      chat={chat}
      people={people}
      avatar={avatar}
      timeZone="UTC"
      onSelectTab={noop}
      onSelectPeer={noop}
      onDraft={noop}
      onSend={noop}
      onRetryHistory={noop}
      onClose={noop}
    />,
  );

/** The opening tag of the tab button for `tab`. */
const tabTag = (html: string, tab: string) =>
  html.match(new RegExp(`<button[^>]*data-tab="${tab}"[^>]*>[\\s\\S]*?</button>`))?.[0] ?? '';

describe('ChatPanelView', () => {
  it('shows three tabs with exactly one selected (Req 20.1)', () => {
    const html = render(state([]));
    expect(html.match(/role="tab"/g)).toHaveLength(3);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(tabTag(html, 'nearby')).toContain('aria-selected="true"');
    for (const label of ['Nearby', 'Everyone', 'Direct messages']) expect(html).toContain(label);
    expect(html).toContain(NO_MESSAGES_TEXT);
  });

  it('shows the icon, name, local HH:MM time, and body of a message (Req 20.2)', () => {
    const html = render(state([{ type: 'received', message: msg() }]));
    expect(html).toContain('class="chat-message__icon"');
    expect(html).toContain('<canvas');
    expect(html).toContain('<span class="chat-message__name">Ada</span>');
    expect(html).toMatch(/<time class="chat-message__time"[^>]*>21:30<\/time>/);
    expect(html).toContain('<p class="chat-message__body">hello</p>');
  });

  it('renders markup in a body as literal text (Req 19.7)', () => {
    const body = '<b>x</b><script>alert(1)</script>&amp;';
    const html = render(state([{ type: 'received', message: msg({ body }) }]));
    expect(html).not.toContain('<b>x</b>');
    expect(html).not.toContain('<script>');
    expect(html).toContain(
      '<p class="chat-message__body">&lt;b&gt;x&lt;/b&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;amp;</p>',
    );
  });

  it('keeps the typed text and shows the rule after a rejected send (Req 19.6)', () => {
    const typed = state([{ type: 'draft', key: 'nearby', text: 'boo' }]);
    const sent = beginSend(typed, 'c1').state;
    const rejected = reduceChat(sent, {
      type: 'rejected',
      rejection: { clientId: 'c1', field: 'body', message: '' },
    });
    const html = render(rejected);
    expect(html).toMatch(/<textarea[^>]*aria-invalid="true"[^>]*>boo<\/textarea>/);
    expect(html).toContain(`role="alert">${CHAT_BODY_RULE_MESSAGE}</p>`);
  });

  it('shows one wax-seal Send button, disabled while a send waits', () => {
    const typed = state([{ type: 'draft', key: 'nearby', text: 'boo' }]);
    expect(render(typed).match(/class="wax-seal-button"/g)).toHaveLength(1);
    const html = render(beginSend(typed, 'c1').state);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*class="wax-seal-button"/);
  });

  it('shows unread badges with formatUnread and hides them at 0 (Req 20.4)', () => {
    const many = Array.from({ length: 120 }, (_, i): ChatAction => ({
      type: 'received',
      message: msg({ id: `e${i}`, channel: 'everyone' }),
    }));
    const html = render(
      state([
        ...many,
        { type: 'received', message: msg({ id: 'd1', channel: 'dm', recipientId: 'me' }) },
      ]),
    );
    expect(tabTag(html, 'everyone')).toContain('>99+</span>');
    expect(tabTag(html, 'dm')).toContain('>1</span>');
    expect(tabTag(html, 'nearby')).not.toContain('chat-badge');
  });

  it('lists people in the room to message on the Direct messages tab', () => {
    const html = render(state([{ type: 'select-tab', tab: 'dm' }]));
    expect(html).toContain(CHOOSE_PEER_TEXT);
    expect(html).toMatch(/data-user-id="ada"[^>]*aria-pressed="false"/);
    expect(html).toContain('<span>Bo</span>');
    expect(html).not.toContain('<textarea');
  });
});

describe('ChatPanelView attachments (Req 54.1, 54.10)', () => {
  const renderWith = (chat: ChatState, canAttach: boolean) =>
    renderToStaticMarkup(
      <ChatPanelView
        chat={chat}
        people={people}
        avatar={avatar}
        timeZone="UTC"
        spaceId="space-1"
        canAttach={canAttach}
        onSelectTab={noop}
        onSelectPeer={noop}
        onDraft={noop}
        onSend={noop}
        onRetryHistory={noop}
        onClose={noop}
        onAttachFiles={noop}
        onRemoveAttachment={noop}
      />,
    );
  const everyone = (more: ChatAction[] = []) =>
    state([{ type: 'select-tab', tab: 'everyone' }, ...more]);
  const chip = (localId: string, over: Partial<PendingAttachment> = {}): ChatAction => ({
    type: 'attachment-added',
    key: 'everyone',
    item: {
      localId,
      name: `${localId}.png`,
      size: 2048,
      status: 'uploading',
      progress: 0.4,
      ...over,
    },
  });

  it('shows the paperclip only to a Role that may upload, and never on Nearby', () => {
    expect(renderWith(everyone(), true)).toContain('class="haunted-button chat-form__attach"');
    expect(renderWith(everyone(), true)).toContain('type="file"');
    // A Guest's view has no paperclip and no file input.
    const guest = renderWith(everyone(), false);
    expect(guest).not.toContain('chat-form__attach');
    expect(guest).not.toContain('type="file"');
    expect(renderWith(state([]), true)).not.toContain('chat-form__attach');
  });

  it('shows pending chips with progress, an upload error, and a remove action', () => {
    const html = renderWith(
      everyone([chip('a'), chip('b', { status: 'failed', error: 'Too many uploads.' })]),
      true,
    );
    expect(html).toContain('<span class="attachment-chip__name">a.png</span>');
    expect(html).toContain('2.0 KB');
    expect(html).toMatch(/<progress[^>]*value="40"/);
    expect(html).toContain(
      '<span class="attachment-chip__error" role="alert">Too many uploads.</span>',
    );
    expect(html).toContain('aria-label="Remove a.png"');
  });

  it('disables the paperclip once 3 files wait on the message', () => {
    const attachTag = (html: string) => html.match(/<button[^>]*chat-form__attach"[^>]*>/)?.[0];
    const two = renderWith(everyone([chip('a'), chip('b')]), true);
    expect(attachTag(two)).not.toContain('disabled=""');
    const three = renderWith(everyone([chip('a'), chip('b'), chip('c')]), true);
    expect(attachTag(three)).toContain('disabled=""');
    expect(three.match(/attachment-chip--pending/g)).toHaveLength(3);
  });

  it('shows stored attachments as download chips and never inline', () => {
    const message = msg({
      channel: 'everyone',
      body: '',
      attachments: [
        { id: 'att 1', name: 'ghost.png', size: 1536, contentType: 'image/png' },
        { id: 'att2', name: 'notes.txt', size: 12, contentType: 'text/plain; charset=utf-8' },
      ],
    });
    const html = renderWith(everyone([{ type: 'received', message }]), false);
    expect(html).toContain('<span class="attachment-chip__name">ghost.png</span>');
    expect(html).toContain('<span class="attachment-chip__size">1.5 KB</span>');
    expect(html).toContain('href="/api/spaces/space-1/attachments/att%201"');
    expect(html).toContain('download="ghost.png"');
    expect(html).toContain('rel="noopener"');
    expect(html).toContain('<span class="attachment-chip__size">12 B</span>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('<object');
    // An attachment-only message has no empty body paragraph.
    expect(html).not.toContain('<p class="chat-message__body"></p>');
  });
});

describe('ChatButtonView', () => {
  it('shows the total unread count while the panel is closed', () => {
    const closed = renderToStaticMarkup(<ChatButtonView open={false} unread={3} onToggle={noop} />);
    expect(closed).toContain('aria-label="Chat, 3 unread messages"');
    expect(closed).toContain('>3</span>');
    const open = renderToStaticMarkup(<ChatButtonView open unread={3} onToggle={noop} />);
    expect(open).not.toContain('chat-badge');
  });
});

describe('NotificationLettersView', () => {
  it('shows a DM letter with the sender name and unread count (Req 20.6)', () => {
    const letter: AppNotification = {
      id: 'dm:ada:1',
      kind: 'dm',
      text: 'Ada: 2 unread direct messages',
      senderId: 'ada',
      senderName: '<i>Ada</i>',
      unread: 2,
      createdAt: 1,
      shownAt: 1,
    };
    const html = renderToStaticMarkup(
      <NotificationLettersView visible={[letter]} onActivate={noop} onDismiss={noop} />,
    );
    expect(html).toContain('<span class="notice-letter__sender">&lt;i&gt;Ada&lt;/i&gt;</span>');
    expect(html).toContain('2 unread direct messages');
    expect(html).toContain('class="notice-letter__seal"');
  });
});

describe('Chat panel header (Req 60.4)', () => {
  it('has a "✕" close button in its header instead of a Close button', () => {
    const html = render(state([]));
    expect(html).toContain('class="panel-header"');
    expect(html).toContain('aria-label="Close Chat"');
    expect(html).not.toContain('>Close</button>');
  });
});
