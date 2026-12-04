import type { GameMap } from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import {
  AREA_BANNER_MS,
  areaBannerStep,
  INITIAL_AREA_BANNER,
  PRIVATE_AREA_LINE,
  visibleBanner,
} from './area-banner-state';

// Only `areas` matters to the banner; the layers are left empty.
const map = {
  width: 20,
  height: 10,
  tileSize: 32,
  layers: {} as GameMap['layers'],
  objects: [],
  areas: [
    { name: 'Lobby', type: 'public', col: 0, row: 0, w: 5, h: 5 },
    { name: 'The Library', type: 'private', col: 10, row: 0, w: 5, h: 5 },
  ],
} as GameMap;

describe('room banner (Req 58.8)', () => {
  it('shows the Area name for 3 s on entering a named Area', () => {
    const s = areaBannerStep(INITIAL_AREA_BANNER, map, { col: 1, row: 1 }, 1000);
    expect(s.areaName).toBe('Lobby');
    expect(s.banner).toEqual({ name: 'Lobby', isPrivate: false, shownAt: 1000, until: 4000 });
    expect(AREA_BANNER_MS).toBe(3000);
    expect(visibleBanner(s, 3999)?.name).toBe('Lobby');
    expect(visibleBanner(s, 4000)).toBeNull();
  });

  it('marks a Private_Area, whose banner carries the private line', () => {
    const s = areaBannerStep(INITIAL_AREA_BANNER, map, { col: 11, row: 2 }, 0);
    expect(s.banner?.isPrivate).toBe(true);
    expect(PRIVATE_AREA_LINE).toBe('Private: only people inside can hear you');
  });

  it('does not show again for steps inside the same Area', () => {
    const first = areaBannerStep(INITIAL_AREA_BANNER, map, { col: 1, row: 1 }, 0);
    expect(areaBannerStep(first, map, { col: 2, row: 1 }, 5000)).toBe(first);
  });

  it('keeps the banner when leaving every Area, and shows it again on re-entry', () => {
    const inLobby = areaBannerStep(INITIAL_AREA_BANNER, map, { col: 1, row: 1 }, 0);
    const outside = areaBannerStep(inLobby, map, { col: 7, row: 7 }, 500);
    expect(outside.areaName).toBeNull();
    expect(outside.banner).toBe(inLobby.banner);
    const back = areaBannerStep(outside, map, { col: 1, row: 1 }, 9000);
    expect(back.banner?.shownAt).toBe(9000);
  });

  it('replaces the banner when walking straight into another Area', () => {
    const inLobby = areaBannerStep(INITIAL_AREA_BANNER, map, { col: 1, row: 1 }, 0);
    const library = areaBannerStep(inLobby, map, { col: 10, row: 1 }, 1000);
    expect(library.banner?.name).toBe('The Library');
  });
});
