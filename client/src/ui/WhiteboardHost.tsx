import { lazy, Suspense, useEffect, useState } from 'react';
import type { ClientEvents, ConnectionState, EventBus } from '../bus';

// Yjs and the board load only when a Chalkboard first opens, keeping them off the join path.
const WhiteboardPanel = lazy(() =>
  import('./WhiteboardPanel').then((m) => ({ default: m.WhiteboardPanel })),
);

interface OpenBoard {
  chalkboardId: string;
  /** Whether the SpaceRoom connection is up now (read when the board starts). */
  isConnected: () => boolean;
}

/**
 * Shows the Whiteboard for `interact:open` on a Chalkboard and unmounts it on
 * `interact:close` for that object; the Close button emits `interact:close` (Req 23.5).
 * Mounted with the World screen, before the SpaceConnection starts, so it knows the
 * connection state when a board opens.
 */
export function WhiteboardHost({ bus }: { bus: EventBus<ClientEvents> }) {
  const [open, setOpen] = useState<OpenBoard | null>(null);
  useEffect(() => {
    let connection: ConnectionState = 'connecting';
    const offConnection = bus.on('net:connection', ({ state }) => {
      connection = state;
    });
    const offOpen = bus.on('interact:open', ({ objectId, type }) => {
      if (type === 'chalkboard') {
        setOpen({ chalkboardId: objectId, isConnected: () => connection === 'connected' });
      }
    });
    const offClose = bus.on('interact:close', ({ objectId }) => {
      setOpen((current) => (current?.chalkboardId === objectId ? null : current));
    });
    return () => {
      offConnection();
      offOpen();
      offClose();
    };
  }, [bus]);
  if (open === null) return null;
  const { chalkboardId } = open;
  return (
    <Suspense fallback={null}>
      <WhiteboardPanel
        key={chalkboardId}
        chalkboardId={chalkboardId}
        bus={bus}
        isConnected={open.isConnected}
        onClose={() => bus.emit('interact:close', { objectId: chalkboardId })}
      />
    </Suspense>
  );
}
