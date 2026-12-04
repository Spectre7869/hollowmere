/**
 * Pure model of the room banner (Req 58.8). When the local Avatar's Tile lies in a named
 * Area other than the one it was last in, a banner with the Area name shows for 3 s, with
 * a second line for a Private_Area. Walking out of every Area keeps the current banner
 * until it expires, and walking back in shows it again.
 */
import { areaContaining, type GameMap, type Tile } from '@hollowmere/shared';

/** How long the banner shows (Req 58.8). */
export const AREA_BANNER_MS = 3000;
/** The second line for a Private_Area (Req 58.8). */
export const PRIVATE_AREA_LINE = 'Private: only people inside can hear you';

export interface AreaBanner {
  name: string;
  isPrivate: boolean;
  /** When it was shown and when it hides (ms). */
  shownAt: number;
  until: number;
}

export interface AreaBannerState {
  /** The named Area the Avatar is in now, or null outside every Area. */
  areaName: string | null;
  banner: AreaBanner | null;
}

export const INITIAL_AREA_BANNER: AreaBannerState = { areaName: null, banner: null };

/** The state after the local Avatar moved to `tile` at `now`. */
export function areaBannerStep(
  state: AreaBannerState,
  map: GameMap,
  tile: Tile,
  now: number,
): AreaBannerState {
  const area = areaContaining(map, tile);
  const name = area === null || area.name.trim() === '' ? null : area.name;
  if (name === state.areaName) return state;
  if (area === null || name === null) return { areaName: null, banner: state.banner };
  return {
    areaName: name,
    banner: { name, isPrivate: area.type === 'private', shownAt: now, until: now + AREA_BANNER_MS },
  };
}

/** The banner to draw at `now`, or null once it has expired. */
export function visibleBanner(state: AreaBannerState, now: number): AreaBanner | null {
  return state.banner !== null && now < state.banner.until ? state.banner : null;
}
