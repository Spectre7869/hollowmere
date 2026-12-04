import { useEffect, useSyncExternalStore } from 'react';
import type { GameMap, Tile } from '@hollowmere/shared';
import type { ClientEvents, EventBus } from '../bus';
import {
  ALL_CANDY_TEXT,
  candyChipText,
  candyFoundText,
  candyHunt,
  type CandyFind,
  type CandyHunt,
} from '../candy/candy-hunt';

/**
 * What a found candy announces (Req 59.3): the "Candy found!" letter, and for the last
 * candy a Party World reaction over the local Avatar and the all-found letter.
 */
export function announceCandy(bus: EventBus<ClientEvents>, find: CandyFind): void {
  bus.emit('world:notice', { message: candyFoundText(find.found, find.total) });
  if (!find.all) return;
  bus.emit('reaction:send', { icon: 'party' });
  bus.emit('world:notice', { message: ALL_CANDY_TEXT });
}

/** The "🍬 3/8" chip; nothing while the Map has no candies. */
export function CandyChipView({
  found,
  total,
  bonus,
}: {
  found: number;
  total: number;
  bonus: number;
}) {
  if (total === 0) return null;
  const extra = bonus > 0 ? `, plus ${bonus} bonus` : '';
  return (
    <span
      className="candy-chip"
      role="img"
      aria-label={`Candy found: ${found} of ${total}${extra}`}
    >
      {candyChipText(found, total, bonus)}
    </span>
  );
}

/** The chip next to the Space name (Req 59.3), following the Hunt. */
export function CandyChip({ hunt = candyHunt }: { hunt?: CandyHunt }) {
  const s = useSyncExternalStore(hunt.subscribe, hunt.getSnapshot, hunt.getSnapshot);
  return <CandyChipView found={s.found.size} total={s.spots.length} bonus={s.bonus} />;
}

/**
 * Runs the Candy Hunt for the World screen (Req 59.1–59.4): starts it once the Map loads,
 * follows the local Avatar's Tile from the bus (the placed Tile, then predicted steps and
 * reconciles, like the door Knock), and announces each candy found. Draws nothing itself;
 * the World_Renderer draws the candies and the chip sits by the Space name.
 */
export function CandyHuntHost({
  bus,
  map,
  spaceId,
  hunt = candyHunt,
}: {
  bus: EventBus<ClientEvents>;
  map: GameMap | null;
  spaceId: string;
  hunt?: CandyHunt;
}) {
  useEffect(() => {
    if (map === null) return;
    hunt.start(spaceId, map);
    const visit = (tile: Tile) => {
      const find = hunt.visit(tile);
      if (find !== null) announceCandy(bus, find);
    };
    const offs = [
      bus.on('presence:local', ({ presence }) => visit({ col: presence.col, row: presence.row })),
      bus.on('movement:step', ({ to }) => visit(to)),
      bus.on('movement:reconcile', ({ tile }) => visit(tile)),
    ];
    return () => {
      offs.forEach((off) => off());
      hunt.stop();
    };
  }, [bus, map, spaceId, hunt]);
  return null;
}
