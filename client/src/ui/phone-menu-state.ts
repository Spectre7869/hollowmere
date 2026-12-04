/**
 * The phone Menu (Req 60.3): on touch-only devices the toolbar keeps Microphone, Camera,
 * Reactions, and Chat, and every other control moves into a sheet of large tiles. Each
 * tile presses the toolbar control it stands for, which stays in the page but hidden, so
 * the control keeps its own behavior and state.
 */

/** The toolbar controls the Menu holds, as named by their `data-menu-item` attribute. */
export type MenuItem =
  'people' | 'status' | 'devices' | 'settings' | 'postcard' | 'share' | 'members';

export interface MenuTile {
  item: MenuItem;
  label: string;
  /** A repository image for the tile. */
  icon: string;
}

/** Every tile, in the order the sheet shows them (Req 60.3). */
export const MENU_TILES: readonly MenuTile[] = [
  { item: 'people', label: 'People', icon: 'icons/people.png' },
  { item: 'status', label: 'Status', icon: 'icons/status-available.png' },
  { item: 'devices', label: 'Devices', icon: 'icons/settings.png' },
  { item: 'settings', label: 'Settings', icon: 'icons/settings.png' },
  // The Ghost reaction icon, as on the postcard button (Req 60.10).
  { item: 'postcard', label: 'Postcard', icon: 'icons/reactions/ghost.png' },
  { item: 'share', label: 'Share screen', icon: 'icons/screen-share.png' },
  { item: 'members', label: 'Members', icon: 'icons/members.png' },
];

export const MENU_LABEL = 'Menu';

/**
 * The tiles to show: those whose toolbar control is present and usable right now. Share
 * screen shows only where the share control is shown and enabled (Req 52.1, 52.3), and
 * Members only for Users who see the Members control (Req 36.1).
 */
export function menuTiles(available: ReadonlySet<MenuItem>): MenuTile[] {
  return MENU_TILES.filter((t) => available.has(t.item));
}

/** The slice of a toolbar control the Menu reads. */
export interface MenuTarget {
  getAttribute(name: string): string | null;
  readonly disabled?: boolean;
}

/** The usable controls among `targets` (each with a `data-menu-item`). */
export function availableItems(targets: Iterable<MenuTarget>): Set<MenuItem> {
  const known = new Set<string>(MENU_TILES.map((t) => t.item));
  const out = new Set<MenuItem>();
  for (const t of targets) {
    const item = t.getAttribute('data-menu-item');
    if (item !== null && known.has(item) && t.disabled !== true) out.add(item as MenuItem);
  }
  return out;
}
