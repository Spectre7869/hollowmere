import { useEffect, useState } from 'react';
import type { GameMap, Tile } from '@hollowmere/shared';
import type { ClientEvents, EventBus } from '../bus';
import {
  areaBannerStep,
  INITIAL_AREA_BANNER,
  PRIVATE_AREA_LINE,
  visibleBanner,
  type AreaBanner,
} from './area-banner-state';

/** The parchment room banner: the Area name, and the private line for a Private_Area. */
export function AreaBannerView({ banner }: { banner: AreaBanner | null }) {
  if (banner === null) return null;
  return (
    <div className="area-banner" role="status" aria-live="polite" data-private={banner.isPrivate}>
      <span className="area-banner__name">{banner.name}</span>
      {banner.isPrivate && <span className="area-banner__private">{PRIVATE_AREA_LINE}</span>}
    </div>
  );
}

/**
 * The room banner in the World chrome (Req 58.8): follows the local Avatar's Tile from the
 * bus like the door Knock (the placed Tile, then predicted steps and reconciles), and shows
 * the banner for 3 s on entering a named Area. It takes no clicks.
 */
export function AreaBannerHost({ bus, map }: { bus: EventBus<ClientEvents>; map: GameMap | null }) {
  const [tile, setTile] = useState<Tile | null>(null);
  const [state, setState] = useState(INITIAL_AREA_BANNER);
  const [, setExpired] = useState(0);
  useEffect(() => {
    const offs = [
      bus.on('presence:local', ({ presence }) =>
        setTile((t) => t ?? { col: presence.col, row: presence.row }),
      ),
      bus.on('movement:step', ({ to }) => setTile({ col: to.col, row: to.row })),
      bus.on('movement:reconcile', ({ tile: t }) => setTile({ col: t.col, row: t.row })),
    ];
    return () => offs.forEach((off) => off());
  }, [bus]);
  useEffect(() => {
    if (map === null || tile === null) return;
    setState((s) => areaBannerStep(s, map, tile, performance.now()));
  }, [map, tile]);
  const banner = visibleBanner(state, performance.now());
  useEffect(() => {
    if (banner === null) return;
    // Re-render once the banner expires, so it leaves on time.
    const timer = setTimeout(
      () => setExpired((n) => n + 1),
      Math.max(0, banner.until - performance.now()),
    );
    return () => clearTimeout(timer);
  }, [banner]);
  // A new key restarts the fade for each new banner.
  return <AreaBannerView key={banner?.shownAt ?? 'none'} banner={banner} />;
}
