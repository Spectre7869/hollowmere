import { describe, expect, it } from 'vitest';
import * as protocol from './protocol';

const messageNames = Object.entries(protocol)
  .filter(([key]) => key.endsWith('_MESSAGE'))
  .map(([key, value]) => [key, value] as const);

describe('Phase-1 protocol constants', () => {
  it('exports message names that are unique strings', () => {
    expect(messageNames.length).toBeGreaterThan(40);
    for (const [, value] of messageNames) expect(typeof value).toBe('string');
    const values = messageNames.map(([, value]) => value);
    expect(new Set(values).size).toBe(values.length);
  });

  it('uses close codes 4001 and 4002 for kick and ban', () => {
    expect(protocol.KICKED_CLOSE_CODE).toBe(4001);
    expect(protocol.BANNED_CLOSE_CODE).toBe(4002);
  });

  it('keeps the three P0 chat channels and adds channel', () => {
    expect(protocol.CHAT_CHANNELS).toEqual(['nearby', 'everyone', 'dm', 'channel']);
  });

  it('still accepts a P0 ChatSendRequest and ChatDelivery', () => {
    const request: protocol.ChatSendRequest = { channel: 'everyone', body: 'hi' };
    const delivery: protocol.ChatDelivery = {
      id: '1',
      channel: 'dm',
      senderId: 'a',
      senderName: '',
      senderAvatarConfig: '',
      recipientId: 'b',
      body: 'hi',
      createdAt: 0,
    };
    expect(request.body).toBe(delivery.body);
  });
});
