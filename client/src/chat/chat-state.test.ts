import { describe, expect, it } from 'vitest';
import {
  CHAT_BODY_RULE_MESSAGE,
  CHAT_NOT_SENT_MESSAGE,
  CHAT_RECIPIENT_REJECTED_MESSAGE,
  type ChatDelivery,
} from '@hollowmere/shared';
import {
  beginSend,
  currentKey,
  dmKey,
  initialChatState,
  reduceChat,
  totalUnread,
  type ChatAction,
  type ChatState,
} from './chat-state';

const ME = 'me';

let seq = 0;
const msg = (over: Partial<ChatDelivery> = {}): ChatDelivery => ({
  id: `m${++seq}`,
  channel: 'everyone',
  senderId: 'ada',
  senderName: 'Ada',
  senderAvatarConfig: '',
  recipientId: '',
  body: 'hello',
  createdAt: 1000,
  ...over,
});

const run = (actions: ChatAction[], s: ChatState = initialChatState(ME)) =>
  actions.reduce(reduceChat, s);

describe('reduceChat tabs and unread counts (Req 20.1, 20.4, 20.5)', () => {
  it('starts closed on the Nearby tab with nothing unread', () => {
    const s = initialChatState(ME);
    expect(s).toMatchObject({ open: false, tab: 'nearby', dmPeer: null });
    expect(totalUnread(s)).toBe(0);
  });

  it('counts messages from others on tabs the User cannot see, and clears on select', () => {
    const s = run([
      { type: 'open' },
      { type: 'received', message: msg({ channel: 'everyone' }) },
      { type: 'received', message: msg({ channel: 'everyone' }) },
      { type: 'received', message: msg({ channel: 'nearby' }) },
    ]);
    expect(s.unread).toEqual({ nearby: 0, everyone: 2, dm: 0 });
    const selected = reduceChat(s, { type: 'select-tab', tab: 'everyone' });
    expect(selected.tab).toBe('everyone');
    expect(selected.unread.everyone).toBe(0);
  });

  it('counts on the selected tab while the panel is closed, and clears when it opens', () => {
    const s = run([{ type: 'received', message: msg({ channel: 'nearby' }) }]);
    expect(s.unread.nearby).toBe(1);
    expect(reduceChat(s, { type: 'open' }).unread.nearby).toBe(0);
  });

  it('never counts the local User’s own messages', () => {
    const s = run([{ type: 'received', message: msg({ senderId: ME }) }]);
    expect(totalUnread(s)).toBe(0);
  });

  it('counts a DM from another peer on that peer while a different DM is open', () => {
    const s = run([
      { type: 'open-dm', peerId: 'ada' },
      { type: 'received', message: msg({ channel: 'dm', senderId: 'bo', recipientId: ME }) },
    ]);
    expect(s.unread.dm).toBe(0);
    expect(s.peerUnread).toEqual({ bo: 1 });
    expect(reduceChat(s, { type: 'select-peer', peerId: 'bo' }).peerUnread).toEqual({});
  });
});

describe('reduceChat messages (Req 19.8, 20.3)', () => {
  it('files DMs under the peer, for messages sent and received', () => {
    const s = run([
      {
        type: 'received',
        message: msg({ id: 'a', channel: 'dm', senderId: 'ada', recipientId: ME }),
      },
      {
        type: 'received',
        message: msg({ id: 'b', channel: 'dm', senderId: ME, recipientId: 'ada' }),
      },
    ]);
    expect(s.messages[dmKey('ada')]!.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('dedupes by id when history and live messages overlap, ordered by createdAt', () => {
    const live = msg({ id: 'x2', createdAt: 2000 });
    const s = run([
      { type: 'open' },
      { type: 'received', message: live },
      {
        type: 'history-loaded',
        key: 'everyone',
        messages: [msg({ id: 'x1', createdAt: 1000 }), live, msg({ id: 'x3', createdAt: 3000 })],
      },
      { type: 'received', message: msg({ id: 'x0', createdAt: 500 }) },
      { type: 'received', message: live },
    ]);
    expect(s.messages.everyone!.map((m) => m.id)).toEqual(['x0', 'x1', 'x2', 'x3']);
    expect(s.history.everyone).toBe('loaded');
    // Only the 2 distinct live deliveries count: history is not new, and the repeat is ignored.
    expect(s.unread.everyone).toBe(2);
  });
});

describe('sending and rejections (Req 19.6, 19.10, 19.11)', () => {
  /** The panel open on Nearby with `text` typed. */
  const typed = (text: string) => run([{ type: 'open' }, { type: 'draft', key: 'nearby', text }]);

  it('builds the request for the selected Channel and keeps the draft while pending', () => {
    const s = typed('boo');
    const { state, request } = beginSend(s, 'c1');
    expect(request).toEqual({ channel: 'nearby', body: 'boo', clientId: 'c1' });
    expect(state.drafts.nearby).toBe('boo');
    expect(state.pending).toEqual({ c1: { key: 'nearby', body: 'boo' } });
    // A second send while one is waiting does nothing.
    expect(beginSend(state, 'c2').request).toBeNull();
  });

  it('addresses a DM to the selected peer', () => {
    const s = run([
      { type: 'open-dm', peerId: 'ada' },
      { type: 'draft', key: dmKey('ada'), text: 'psst' },
    ]);
    expect(beginSend(s, 'c1').request).toEqual({
      channel: 'dm',
      body: 'psst',
      recipientId: 'ada',
      clientId: 'c1',
    });
    const none = run([{ type: 'open' }, { type: 'select-tab', tab: 'dm' }]);
    expect(currentKey(none)).toBeNull();
    expect(beginSend(none, 'c1').request).toBeNull();
  });

  it('shows the length rule and keeps the text for an invalid body, sending nothing', () => {
    const s = typed('   ');
    const { state, request } = beginSend(s, 'c1');
    expect(request).toBeNull();
    expect(state.errors.nearby).toBe(CHAT_BODY_RULE_MESSAGE);
    expect(state.drafts.nearby).toBe('   ');
  });

  it('clears the draft when the sender’s own copy arrives', () => {
    const sent = reduceChat(typed('boo'), { type: 'send', clientId: 'c1' });
    const s = reduceChat(sent, {
      type: 'received',
      message: msg({ channel: 'nearby', senderId: ME, body: 'boo', clientId: 'c1' }),
    });
    expect(s.drafts.nearby).toBe('');
    expect(s.pending).toEqual({});
    expect(s.messages.nearby).toHaveLength(1);
  });

  it('keeps text typed after the send when the delivery arrives', () => {
    const sent = reduceChat(typed('boo'), { type: 'send', clientId: 'c1' });
    const edited = reduceChat(sent, { type: 'draft', key: 'nearby', text: 'boo!' });
    const s = reduceChat(edited, {
      type: 'received',
      message: msg({ channel: 'nearby', senderId: ME, body: 'boo', clientId: 'c1' }),
    });
    expect(s.drafts.nearby).toBe('boo!');
  });

  it.each([
    ['body', 'server says no', CHAT_BODY_RULE_MESSAGE],
    ['recipientId', 'x', CHAT_RECIPIENT_REJECTED_MESSAGE],
    ['storage', 'x', CHAT_NOT_SENT_MESSAGE],
    ['rate', 'Slow down.', 'Slow down.'],
    ['connection', '', CHAT_NOT_SENT_MESSAGE],
  ])('keeps the text and shows the message for a %s rejection', (field, message, shown) => {
    const sent = reduceChat(typed('boo'), { type: 'send', clientId: 'c1' });
    const s = reduceChat(sent, { type: 'rejected', rejection: { clientId: 'c1', field, message } });
    expect(s.drafts.nearby).toBe('boo');
    expect(s.errors.nearby).toBe(shown);
    expect(s.pending).toEqual({});
  });

  it('reports a send with no answer as not sent', () => {
    const sent = reduceChat(typed('boo'), { type: 'send', clientId: 'c1' });
    const s = reduceChat(sent, { type: 'send-timeout', clientId: 'c1' });
    expect(s.errors.nearby).toBe(CHAT_NOT_SENT_MESSAGE);
    expect(s.drafts.nearby).toBe('boo');
    expect(reduceChat(s, { type: 'send-timeout', clientId: 'c1' })).toBe(s);
  });

  it('clears the shown error when the User edits the text', () => {
    const { state } = beginSend(typed(''), 'c1');
    expect(state.errors.nearby).toBe(CHAT_BODY_RULE_MESSAGE);
    expect(
      reduceChat(state, { type: 'draft', key: 'nearby', text: 'h' }).errors.nearby,
    ).toBeUndefined();
  });
});
