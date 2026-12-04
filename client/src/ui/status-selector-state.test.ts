import { describe, expect, it } from 'vitest';
import { STATUSES } from '@hollowmere/shared';
import {
  displayedStatus,
  INITIAL_STATUS_DISPLAY,
  nextMenuIndex,
  reduceStatusDisplay,
  STATUS_OPTION_LIST,
} from './status-selector-state';

describe('status options (Req 21.1, 21.4)', () => {
  it('offers the 4 Statuses with haunted labels and generated icons', () => {
    expect(STATUS_OPTION_LIST.map((o) => o.status)).toEqual([...STATUSES]);
    expect(STATUS_OPTION_LIST.map((o) => o.label)).toEqual([
      'Available',
      'In a trance',
      'Wandering the halls',
      'Sealed in a coffin',
    ]);
    expect(STATUS_OPTION_LIST.map((o) => o.icon)).toEqual([
      'icons/status-available.png',
      'icons/status-busy.png',
      'icons/status-away.png',
      'icons/status-dnd.png',
    ]);
  });
});

describe('nextMenuIndex', () => {
  it('wraps with arrows and jumps with Home and End', () => {
    expect(nextMenuIndex(3, 'ArrowDown', 4)).toBe(0);
    expect(nextMenuIndex(0, 'ArrowUp', 4)).toBe(3);
    expect(nextMenuIndex(2, 'Home', 4)).toBe(0);
    expect(nextMenuIndex(1, 'End', 4)).toBe(3);
    expect(nextMenuIndex(1, 'a', 4)).toBeNull();
  });
});

describe('reduceStatusDisplay', () => {
  it('shows a choice at once and clears it when the server confirms', () => {
    let s = reduceStatusDisplay(INITIAL_STATUS_DISPLAY, { type: 'choose', status: 'busy' });
    expect(displayedStatus(s)).toBe('busy');
    s = reduceStatusDisplay(s, { type: 'server', status: 'available' });
    expect(displayedStatus(s)).toBe('busy');
    s = reduceStatusDisplay(s, { type: 'server', status: 'busy' });
    expect(s).toEqual({ server: 'busy', pending: null });
  });

  it('reverts to the server value when the choice expires', () => {
    let s = reduceStatusDisplay(INITIAL_STATUS_DISPLAY, { type: 'choose', status: 'dnd' });
    s = reduceStatusDisplay(s, { type: 'expire' });
    expect(displayedStatus(s)).toBe('available');
  });
});
