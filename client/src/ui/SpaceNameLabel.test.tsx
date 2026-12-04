import { renderToStaticMarkup } from 'react-dom/server';
import type { GameMap } from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import { CandyHunt } from '../candy/candy-hunt';
import { SpaceNameLabelView, spaceBoxRight } from './SpaceNameLabel';

const zero = () => new Array<number>(4 * 4).fill(0);
const map: GameMap = {
  width: 4,
  height: 4,
  tileSize: 32,
  layers: { floor: zero(), walls: zero(), objects: zero(), aboveAvatar: zero(), effects: zero() },
  objects: [],
  areas: [{ name: 'Lobby', type: 'public', col: 0, row: 0, w: 4, h: 4 }],
};

describe('Space name box (Req 60.9)', () => {
  it('measures where the box ends from the World screen edge', () => {
    expect(spaceBoxRight({ right: 236.2 }, { left: 0 })).toBe(237);
    expect(spaceBoxRight({ right: 120 }, { left: 20 })).toBe(100);
    expect(spaceBoxRight({ right: 0 }, { left: 50 })).toBe(0);
  });

  it('shows the name and the chip, or the chip alone without a name', () => {
    const hunt = new CandyHunt(null);
    hunt.start('s', map);
    const named = renderToStaticMarkup(
      <SpaceNameLabelView name="Kiroween HQ" hunt={hunt} touchOnly={false} />,
    );
    expect(named).toContain('Kiroween HQ');
    expect(named).toContain('🍬 0/1');
    const chipOnly = renderToStaticMarkup(<SpaceNameLabelView name={null} hunt={hunt} touchOnly />);
    expect(chipOnly).not.toContain('world-space-name__text');
    expect(chipOnly).toContain('🍬 0/1');
  });

  it('renders nothing without a name or candies', () => {
    expect(
      renderToStaticMarkup(<SpaceNameLabelView name="" hunt={new CandyHunt(null)} touchOnly />),
    ).toBe('');
  });
});
