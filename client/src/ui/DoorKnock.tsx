import { useEffect, useMemo, useState } from 'react';
import type { GameMap, Tile } from '@hollowmere/shared';
import type { ClientEvents, EventBus } from '../bus';
import { useImageUrl } from './assets-context';
import { doorKnockActions, knockLabel, type DoorKnockAction } from './door-knock-state';

/** A "Knock on {Area}" button with the knock glyph (Req 45.1, 45.7). */
export function KnockButton({
  areaId,
  className,
  onKnock,
}: {
  areaId: string;
  className: string;
  onKnock(areaId: string): void;
}) {
  const label = knockLabel(areaId);
  return (
    <button
      type="button"
      className={className}
      data-action="knock"
      data-area-id={areaId}
      aria-label={label}
      onClick={() => onKnock(areaId)}
    >
      {label}
    </button>
  );
}

/** The door Knock actions, one button per Area; nothing when none is available. */
export function DoorKnockView({
  actions,
  onKnock,
}: {
  actions: readonly DoorKnockAction[];
  onKnock(areaId: string): void;
}) {
  const icon = useImageUrl('icons/knock.png');
  if (actions.length === 0) return null;
  return (
    <div className="door-knock" role="group" aria-label="Knock on a door">
      {actions.map((a) => (
        <button
          key={a.areaId}
          type="button"
          className="haunted-button door-knock__button"
          data-action="knock"
          data-area-id={a.areaId}
          aria-label={a.label}
          onClick={() => onKnock(a.areaId)}
        >
          <span
            aria-hidden="true"
            className="glyph-icon"
            style={icon === undefined ? undefined : { backgroundImage: icon }}
          />
          <span>{a.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The door Knock action in the World chrome (Req 45.1): follows the local Avatar's Tile from
 * the bus (the placed Tile, then predicted steps and reconciles) and shows one button per
 * Private_Area whose door is within 1 Tile. Activating one emits `knock:send`.
 */
export function DoorKnock({ bus, map }: { bus: EventBus<ClientEvents>; map: GameMap | null }) {
  const [tile, setTile] = useState<Tile | null>(null);
  useEffect(() => {
    const offs = [
      // Later Presences carry the server's older Tile; only the placement starts the Tile.
      bus.on('presence:local', ({ presence }) =>
        setTile((t) => t ?? { col: presence.col, row: presence.row }),
      ),
      bus.on('movement:step', ({ to }) => setTile({ col: to.col, row: to.row })),
      bus.on('movement:reconcile', ({ tile: t }) => setTile({ col: t.col, row: t.row })),
    ];
    return () => offs.forEach((off) => off());
  }, [bus]);
  const actions = useMemo(() => doorKnockActions(map, tile), [map, tile]);
  return (
    <DoorKnockView actions={actions} onKnock={(areaId) => bus.emit('knock:send', { areaId })} />
  );
}
