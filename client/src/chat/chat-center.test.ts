import { describe, expect, it } from 'vitest';
import { err, ok, type ChatDelivery, type ChatSendRequest } from '@hollowmere/shared';
import { createEventBus, type ClientEvents } from '../bus';
import type { HistoryTarget } from './chat-api';
import {
  CHAT_SEND_TIMEOUT_MS,
  ChatCenter,
  KNOCK_UNHEARD_MESSAGE,
  type ChatTimers,
  TRICK_OR_TREAT_LETTER_MS,
} from './chat-center';
import { dmKey } from './chat-state';

const ME = 'me';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Manual timers driven by a test clock. */
class FakeTimers implements ChatTimers {
  now = 0;
  private next = 1;
  private readonly pending = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.pending.set(id, { at: this.now + ms, fn });
    return id;
  }
  clearTimeout(handle: unknown): void {
    this.pending.delete(handle as number);
  }
  advance(to: number): void {
    for (;;) {
      const due = [...this.pending.entries()]
        .filter(([, t]) => t.at <= to)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (due === undefined) break;
      this.pending.delete(due[0]);
      this.now = due[1].at;
      due[1].fn();
    }
    this.now = to;
  }
}

let seq = 0;
const dm = (senderId: string, over: Partial<ChatDelivery> = {}): ChatDelivery => ({
  id: `m${++seq}`,
  channel: 'dm',
  senderId,
  senderName: senderId.toUpperCase(),
  senderAvatarConfig: '',
  recipientId: ME,
  body: 'boo',
  createdAt: seq,
  ...over,
});

function setup() {
  const bus = createEventBus<ClientEvents>();
  const timers = new FakeTimers();
  const requests: HistoryTarget[] = [];
  const history = new Map<string, ChatDelivery[] | null>();
  const center = new ChatCenter({
    bus,
    spaceId: 'space-1',
    localUserId: ME,
    now: () => timers.now,
    timers,
    fetchHistory: async (_space, target) => {
      requests.push(target);
      const list = history.get('dm' in target ? target.dm : 'everyone');
      return list === null ? err('history', 'down') : ok(list ?? []);
    },
  });
  center.start();
  const sent: ChatSendRequest[] = [];
  bus.on('chat:send', (r) => sent.push(r));
  return { bus, timers, center, requests, history, sent };
}

const letters = (center: ChatCenter) =>
  center.getSnapshot().notifications.visible.map((n) => [n.senderId, n.unread]);

describe('ChatCenter DM letters (Req 20.6–20.8)', () => {
  it('groups DMs into one letter per sender while the panel is closed', () => {
    const { bus, center, timers } = setup();
    bus.emit('chat:message', dm('ada'));
    bus.emit('chat:message', dm('bo'));
    timers.advance(3000);
    bus.emit('chat:message', dm('ada'));
    expect(letters(center)).toEqual([
      ['ada', 2],
      ['bo', 1],
    ]);
    // Ada's timer restarted at 3 s; Bo's letter goes at 5 s, Ada's at 8 s.
    timers.advance(5000);
    expect(letters(center)).toEqual([['ada', 2]]);
    timers.advance(8000);
    expect(letters(center)).toEqual([]);
  });

  it('creates no letter while the panel is open, or for the User’s own DMs', () => {
    const { bus, center } = setup();
    bus.emit('chat:message', dm(ME, { recipientId: 'ada' }));
    center.open();
    bus.emit('chat:message', dm('ada'));
    expect(letters(center)).toEqual([]);
  });

  it('opens the conversation with the sender and dismisses the letter on activation', async () => {
    const { bus, center, requests } = setup();
    bus.emit('chat:message', dm('ada'));
    const id = center.getSnapshot().notifications.visible[0]!.id;
    center.activateNotification(id);
    const { chat, notifications } = center.getSnapshot();
    expect(chat).toMatchObject({ open: true, tab: 'dm', dmPeer: 'ada' });
    expect(chat.unread.dm).toBe(0);
    expect(notifications.visible).toEqual([]);
    expect(requests).toEqual([{ dm: 'ada' }]);
    await flush();
    expect(center.getSnapshot().chat.history[dmKey('ada')]).toBe('loaded');
  });
});

describe('ChatCenter sends and history (Req 19.8, 19.11)', () => {
  it('loads Everyone history once when that tab is shown, and retries after a failure', async () => {
    const { center, requests, history } = setup();
    history.set('everyone', null);
    center.open();
    expect(requests).toEqual([]); // Nearby has no stored history.
    center.selectTab('everyone');
    await flush();
    expect(center.getSnapshot().chat.history.everyone).toBe('failed');
    history.set('everyone', []);
    center.retryHistory();
    await flush();
    expect(center.getSnapshot().chat.history.everyone).toBe('loaded');
    center.selectTab('nearby');
    center.selectTab('everyone');
    expect(requests).toHaveLength(2);
  });

  it('emits chat:send and reports a send with no answer as not sent', () => {
    const { center, timers, sent } = setup();
    center.open();
    center.setDraft('nearby', 'hello');
    center.send();
    expect(sent).toEqual([{ channel: 'nearby', body: 'hello', clientId: expect.any(String) }]);
    timers.advance(CHAT_SEND_TIMEOUT_MS);
    const { chat } = center.getSnapshot();
    expect(chat.drafts.nearby).toBe('hello');
    expect(chat.errors.nearby).toBeDefined();
  });

  it('cancels the timeout when the sender’s copy arrives', () => {
    const { bus, center, timers, sent } = setup();
    center.open();
    center.setDraft('nearby', 'hello');
    center.send();
    bus.emit('chat:message', {
      ...dm(ME, { channel: 'nearby', recipientId: '', body: 'hello' }),
      clientId: sent[0]!.clientId!,
    });
    timers.advance(CHAT_SEND_TIMEOUT_MS);
    const { chat } = center.getSnapshot();
    expect(chat.drafts.nearby).toBe('');
    expect(chat.errors.nearby).toBeUndefined();
  });
});

describe('ChatCenter denials (Req 35.4)', () => {
  it('turns action:denied into a letter with the server message only', () => {
    const { bus, center } = setup();
    bus.emit('action:denied', {
      action: 'admin:kick',
      reason: 'forbidden',
      message: 'You do not have permission to do that.',
    });
    expect(center.getSnapshot().notifications.visible.map((n) => [n.kind, n.text])).toEqual([
      ['generic', 'You do not have permission to do that.'],
    ]);
  });
});

describe('ChatCenter generic notices (Req 31.8–31.12)', () => {
  const texts = (center: ChatCenter) =>
    center.getSnapshot().notifications.visible.map((n) => n.text);
  const queued = (center: ChatCenter) =>
    center.getSnapshot().notifications.queued.map((n) => n.text);

  it('turns world, media, and avatar notices into letters', () => {
    const { bus, center } = setup();
    bus.emit('world:notice', { message: 'w' });
    bus.emit('media:notice', { message: 'm' });
    bus.emit('avatar:rejected', { field: 'avatar', message: 'a', reason: 'x' });
    expect(texts(center)).toEqual(['w', 'm', 'a']);
  });

  it('shows 3, queues the rest in order, and removes none before 5 s', () => {
    const { bus, center, timers } = setup();
    for (const message of ['1', '2', '3', '4', '5']) bus.emit('world:notice', { message });
    expect(texts(center)).toEqual(['1', '2', '3']);
    expect(queued(center)).toEqual(['4', '5']);
    timers.advance(4999);
    expect(texts(center)).toEqual(['1', '2', '3']);
  });

  it('removes each letter at 5 s and shows the next in the same moment (within 500 ms)', () => {
    const { bus, center, timers } = setup();
    for (const message of ['1', '2', '3', '4']) bus.emit('world:notice', { message });
    timers.advance(5000);
    expect(texts(center)).toEqual(['4']);
    timers.advance(10_000);
    expect(texts(center)).toEqual([]);
  });

  it('dismisses early by id (click or Escape) and promotes the queue front', () => {
    const { bus, center } = setup();
    for (const message of ['1', '2', '3', '4']) bus.emit('world:notice', { message });
    center.dismissNotification(center.getSnapshot().notifications.visible[1]!.id);
    expect(texts(center)).toEqual(['1', '3', '4']);
  });
});

describe('ChatCenter quick-interaction letters (Req 44.1, 45.3, 45.4, 46.2, 46.5, 46.6)', () => {
  const shown = (center: ChatCenter) =>
    center.getSnapshot().notifications.visible.map((n) => [n.kind, n.text]);

  it('writes the Wave, Knock, and knock-result letters', () => {
    const { bus, center } = setup();
    bus.emit('wave:received', { fromId: 'ada', fromName: 'Ada' });
    bus.emit('knock:heard', { userId: 'bo', name: 'Bo', areaId: 'The Library', at: 1 });
    bus.emit('knock:result', { areaId: 'Focus Room', delivered: 2 });
    expect(shown(center)).toEqual([
      ['generic', 'Ada waved at you'],
      ['trickortreat', 'Bo is knocking on The Library'],
      ['generic', 'You knocked on Focus Room.'],
    ]);
  });

  it('answers the knocker from the Knock letter with Treat or Trick (Req 59.6)', () => {
    const { bus, center } = setup();
    const answers: unknown[] = [];
    bus.on('trickortreat:send', (e) => answers.push(e));
    bus.emit('knock:heard', { userId: 'bo', name: 'Bo', areaId: 'The Library', at: 1 });
    const letter = center.getSnapshot().notifications.visible[0]!;
    expect(letter).toMatchObject({
      kind: 'trickortreat',
      action: { type: 'trickortreat', to: 'bo' },
      lifetimeMs: TRICK_OR_TREAT_LETTER_MS,
    });
    expect(TRICK_OR_TREAT_LETTER_MS).toBe(15_000);
    center.trickOrTreatNotification(letter.id, 'trick');
    expect(answers).toEqual([{ to: 'bo', choice: 'trick' }]);
    expect(center.getSnapshot().notifications.visible).toEqual([]);
    // Any other letter is left alone.
    bus.emit('wave:received', { fromId: 'ada', fromName: 'Ada' });
    center.trickOrTreatNotification(center.getSnapshot().notifications.visible[0]!.id, 'treat');
    expect(answers).toHaveLength(1);
  });

  it('says nobody heard a knock that reached no one', () => {
    const { bus, center } = setup();
    bus.emit('knock:result', { areaId: 'Focus Room', delivered: 0 });
    expect(shown(center)).toEqual([['generic', KNOCK_UNHEARD_MESSAGE]]);
  });

  it('shows a dnd denial with the server text', () => {
    const { bus, center } = setup();
    bus.emit('action:denied', {
      action: 'wave',
      reason: 'dnd',
      message: 'Ada cannot be disturbed.',
    });
    expect(shown(center)).toEqual([['generic', 'Ada cannot be disturbed.']]);
  });

  it('turns ring:received into one Ring_Letter per ringer, updated in place', () => {
    const { bus, center, timers } = setup();
    bus.emit('ring:received', { fromId: 'ada', fromName: 'Ada', areaName: '' });
    expect(shown(center)).toEqual([['ring', 'Ada invites you to their spot']]);
    timers.advance(20_000);
    bus.emit('ring:received', { fromId: 'ada', fromName: 'Ada', areaName: 'Lounge' });
    const { visible, queued } = center.getSnapshot().notifications;
    expect(visible).toHaveLength(1);
    expect(queued).toHaveLength(0);
    expect(visible[0]).toMatchObject({
      kind: 'ring',
      text: 'Ada invites you to Lounge',
      action: { type: 'go', userId: 'ada' },
    });
    // The 30 s timer restarted at 20 s.
    timers.advance(49_999);
    expect(shown(center)).toHaveLength(1);
    timers.advance(50_000);
    expect(shown(center)).toEqual([]);
  });

  it('offers a Knock when Follow stops at a private room, and sends it (Req 58.10)', () => {
    const { bus, center } = setup();
    const knocks: string[] = [];
    bus.on('knock:send', ({ areaId }) => knocks.push(areaId));
    bus.emit('follow:door', { name: 'Bo', areaId: 'The Library' });
    const letter = center.getSnapshot().notifications.visible[0]!;
    expect(letter).toMatchObject({
      kind: 'knock',
      text: 'Bo is in The Library. Knock?',
      action: { type: 'knock', areaId: 'The Library' },
    });
    center.goNotification(letter.id);
    expect(knocks).toEqual(['The Library']);
    expect(center.getSnapshot().notifications.visible).toEqual([]);
  });

  it('emits ring:go for the ringer and dismisses the letter on Go', () => {
    const { bus, center } = setup();
    const goes: string[] = [];
    bus.on('ring:go', ({ userId }) => goes.push(userId));
    bus.emit('ring:received', { fromId: 'ada', fromName: 'Ada', areaName: 'Lounge' });
    center.goNotification(center.getSnapshot().notifications.visible[0]!.id);
    expect(goes).toEqual(['ada']);
    expect(shown(center)).toEqual([]);
  });

  it('dismisses a Ring_Letter without walking, and ignores Go on other letters', () => {
    const { bus, center } = setup();
    const goes: string[] = [];
    bus.on('ring:go', ({ userId }) => goes.push(userId));
    bus.emit('wave:received', { fromId: 'bo', fromName: 'Bo' });
    bus.emit('ring:received', { fromId: 'ada', fromName: 'Ada', areaName: '' });
    const [wave, ring] = center.getSnapshot().notifications.visible;
    center.goNotification(wave!.id);
    center.dismissNotification(ring!.id);
    expect(goes).toEqual([]);
    expect(shown(center)).toEqual([['generic', 'Bo waved at you']]);
  });
});
