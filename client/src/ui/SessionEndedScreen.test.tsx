import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ARRIVAL_MESSAGES } from '../arrival/ArrivalMessage';
import { KICKED_MESSAGE, SessionEndedScreen } from './SessionEndedScreen';

const render = (reason: 'kicked' | 'banned') =>
  renderToStaticMarkup(<SessionEndedScreen reason={reason} onRejoin={() => {}} />);

describe('SessionEndedScreen (Req 38.6, 39.4, 1.4)', () => {
  it('tells a kicked User an admin removed them, with one Rejoin seal', () => {
    const html = render('kicked');
    expect(html).toContain(KICKED_MESSAGE.title);
    expect(html).toContain('A Space admin removed you');
    expect(html).toContain('invite link again');
    expect(html).toContain('>Rejoin</span>');
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain('wax-seal-button');
  });

  it('shows a banned User the access-denied message with no Rejoin and no customizer', () => {
    const html = render('banned');
    expect(html).toContain(ARRIVAL_MESSAGES['access-denied'].title);
    expect(html).toContain(ARRIVAL_MESSAGES['access-denied'].body);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('Rejoin');
    expect(html).not.toContain('customizer');
  });
});
