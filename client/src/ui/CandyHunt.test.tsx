import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import styles from '../styles.css?raw';
import { announceCandy, CandyChipView } from './CandyHunt';

describe('Candy Hunt chrome (Req 59.3)', () => {
  it('shows the chip with the count, and nothing without candies', () => {
    const html = renderToStaticMarkup(<CandyChipView found={3} total={8} bonus={0} />);
    expect(html).toContain('🍬 3/8');
    expect(html).toContain('aria-label="Candy found: 3 of 8"');
    expect(renderToStaticMarkup(<CandyChipView found={3} total={8} bonus={1} />)).toContain(
      '🍬 3/8 +1',
    );
    expect(renderToStaticMarkup(<CandyChipView found={0} total={0} bonus={0} />)).toBe('');
  });

  it('announces a find, and the last find with a Party reaction', () => {
    const bus = createEventBus<ClientEvents>();
    const notices: string[] = [];
    const reactions: string[] = [];
    bus.on('world:notice', (e) => notices.push(e.message));
    bus.on('reaction:send', (e) => reactions.push(e.icon));
    const spot = { areaName: 'Lobby', tile: { col: 1, row: 1 } };
    announceCandy(bus, { spot, found: 3, total: 8, all: false });
    expect(notices).toEqual(['Candy found! 3/8']);
    expect(reactions).toEqual([]);
    announceCandy(bus, { spot, found: 8, total: 8, all: true });
    expect(notices.slice(1)).toEqual(['Candy found! 8/8', 'You found every candy in Hollowmere!']);
    expect(reactions).toEqual(['party']);
  });

  it('keeps the chip beside the Space name without clipping it', () => {
    const chip = /\.candy-chip \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(chip).toMatch(/flex: none/);
    const label = /\.world-space-name \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(label).toMatch(/display: flex/);
  });
});
