/**
 * Loads stored chat history (Req 19.8): `GET /api/spaces/:spaceId/chat?channel=everyone`
 * or `?dm=<userId>`, the latest 50 messages oldest first, with the session cookie.
 */
import { err, ok, type ChatDelivery, type Result } from '@hollowmere/shared';
import { apiUrl } from '../net/server-url';
import { parseChatDelivery } from './chat-wire';

export const HISTORY_FAILED_MESSAGE = 'Messages could not be loaded.';

/** Which history to read: the Everyone Channel or the DM pair with `peerId`. */
export type HistoryTarget = { channel: 'everyone' } | { dm: string };

export type FetchChatHistory = (
  spaceId: string,
  target: HistoryTarget,
) => Promise<Result<ChatDelivery[]>>;

export function chatHistoryPath(spaceId: string, target: HistoryTarget): string {
  const query = 'dm' in target ? `dm=${encodeURIComponent(target.dm)}` : 'channel=everyone';
  return `/api/spaces/${encodeURIComponent(spaceId)}/chat?${query}`;
}

/** Fetches one history. Network errors, non-2xx answers, and bad bodies are failures. */
export async function fetchChatHistory(
  spaceId: string,
  target: HistoryTarget,
  doFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<Result<ChatDelivery[]>> {
  let body: unknown;
  try {
    const response = await doFetch(apiUrl(chatHistoryPath(spaceId, target)), {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return err('history', HISTORY_FAILED_MESSAGE);
    body = await response.json();
  } catch {
    return err('history', HISTORY_FAILED_MESSAGE);
  }
  const list = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(list)) return err('history', HISTORY_FAILED_MESSAGE);
  const messages: ChatDelivery[] = [];
  for (const item of list) {
    const m = parseChatDelivery(item);
    if (m !== null) messages.push(m);
  }
  return ok(messages);
}
