import { describe, expect, it } from 'vitest';
import { availableItems, MENU_TILES, menuTiles, type MenuItem } from './phone-menu-state';

const target = (item: string, disabled = false) => ({
  getAttribute: (name: string) => (name === 'data-menu-item' ? item : null),
  disabled,
});

describe('phone Menu tiles (Req 60.3)', () => {
  it('lists People, Status, Devices, Settings, Postcard, Share screen, then Members', () => {
    expect(MENU_TILES.map((t) => t.label)).toEqual([
      'People',
      'Status',
      'Devices',
      'Settings',
      'Postcard',
      'Share screen',
      'Members',
    ]);
  });

  it('shows only the controls present in the toolbar, in order', () => {
    const all = new Set<MenuItem>(['settings', 'people', 'devices', 'status', 'postcard']);
    expect(menuTiles(all).map((t) => t.item)).toEqual([
      'people',
      'status',
      'devices',
      'settings',
      'postcard',
    ]);
  });

  it('leaves out a disabled share control and unknown items', () => {
    const items = availableItems([
      target('people'),
      target('share', true),
      target('members'),
      target('bogus'),
    ]);
    expect([...items].sort()).toEqual(['members', 'people']);
    expect(availableItems([target('share')]).has('share')).toBe(true);
  });
});
