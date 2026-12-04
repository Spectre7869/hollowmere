import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ROOM_CALL_ERROR_MESSAGE } from '../media/room-call';
import { RoomCallErrorView } from './RoomCallError';

describe('RoomCallErrorView (Req 18.10)', () => {
  it('shows the message with a secondary Try again button while the call failed', () => {
    const html = renderToStaticMarkup(<RoomCallErrorView failed onRetry={() => {}} />);
    expect(html).toContain(ROOM_CALL_ERROR_MESSAGE);
    expect(html).toContain('class="haunted-button"');
    expect(html).toContain('>Try again</button>');
    expect(html).not.toContain('wax-seal');
  });

  it('renders nothing otherwise', () => {
    expect(renderToStaticMarkup(<RoomCallErrorView failed={false} onRetry={() => {}} />)).toBe('');
  });
});
