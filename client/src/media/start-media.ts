/**
 * Builds and starts the client media controller on LiveKit. Loaded lazily with the World,
 * so the LiveKit SDK is not part of the arrival screens' bundle.
 */
import type { MediaSelection } from '../arrival/mirror-state';
import type { ClientEvents, EventBus } from '../bus';
import type { DrawnPosition } from '../drawn-positions';
import { LiveKitMediaAdapter } from './livekit-adapter';
import { resolveLiveKitUrl } from './media-config';
import { MediaController } from './media-controller';

export function startMedia(options: {
  bus: EventBus<ClientEvents>;
  localUserId: string;
  selection: MediaSelection | null;
  positions: { get(userId: string): DrawnPosition | undefined };
  audioHost: HTMLElement;
}): MediaController {
  const controller = new MediaController({
    adapter: new LiveKitMediaAdapter(options.audioHost),
    bus: options.bus,
    localUserId: options.localUserId,
    selection: options.selection,
    liveKitUrl: resolveLiveKitUrl(import.meta.env.VITE_LIVEKIT_URL, import.meta.env.DEV),
    positions: options.positions,
  });
  controller.start();
  return controller;
}
