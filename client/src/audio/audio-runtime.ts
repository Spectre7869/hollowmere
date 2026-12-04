/**
 * Starts the Audio_Engine for the page and connects it to the event bus: UI sounds play on
 * wax-seal button presses, panel open and close, a chat message received, a DM letter,
 * entering a Private_Area, and Wave, Knock, and Ring letters (Req 28, 44.8, 45.3, 46.11). The World_Renderer is not touched; everything comes from
 * bus events and document clicks.
 */
import type { AssetLoader } from '../assets/asset-loader';
import type { EventBus, ClientEvents } from '../bus';
import { clientSettings, type SettingsStore } from '../settings';
import { AudioEngine, type UiSoundId } from './audio-engine';
import { QUICK_ACTION_SOUNDS } from './audio-plan';
import { soundSettings, type SoundSettingsStore } from './sound-settings';

export interface AudioRuntimeOptions {
  assets: AssetLoader;
  bus: EventBus<ClientEvents>;
  settings?: SoundSettingsStore;
  display?: SettingsStore;
}

/** The live engine, once started; UI components can read it, never create one. */
let current: AudioEngine | null = null;
export function getAudioEngine(): AudioEngine | null {
  return current;
}

/**
 * Subscribes the bus events that play UI sounds; `play` is the engine's `playUi`, which
 * stays silent while UI sounds are off (Req 28.7). Returns the unsubscribers.
 */
export function wireUiSounds(
  bus: EventBus<ClientEvents>,
  play: (id: UiSoundId) => void,
): Array<() => void> {
  let localUserId = '';
  let localAreaId = '';
  return [
    bus.on('presence:local', ({ presence }) => {
      localUserId = presence.userId;
      const area = presence.inPrivateAreaId;
      if (area !== '' && area !== localAreaId) play('room-enter');
      localAreaId = area;
    }),
    bus.on('chat:message', (m) => {
      // Skip the sender's own copy of a live delivery and any message from this User.
      if (m.clientId !== undefined || m.senderId === localUserId) return;
      play(m.channel === 'dm' ? 'dm-letter' : 'chat-ping');
    }),
    bus.on('interact:open', () => play('panel-open')),
    bus.on('interact:close', () => play('panel-close')),
    // Trick or Treat answers to the knocker (Req 59.8): a treat seals, a trick knocks back.
    bus.on('trickortreat:received', ({ choice }) =>
      play(choice === 'treat' ? 'wax-seal' : 'knock'),
    ),
    // Wave, Knock, and Ring letters (Req 44.8, 45.3, 46.11).
    ...(Object.keys(QUICK_ACTION_SOUNDS) as Array<keyof typeof QUICK_ACTION_SOUNDS>).map((type) =>
      bus.on(type, () => play(QUICK_ACTION_SOUNDS[type])),
    ),
  ];
}

/** Returns a function that stops the engine and removes every listener. */
export function startAudio(options: AudioRuntimeOptions): () => void {
  const { assets, bus } = options;
  const settings = options.settings ?? soundSettings;
  const display = options.display ?? clientSettings;

  const engine = new AudioEngine({
    settings,
    lightsOn: () => display.getSnapshot().lightsOnMode,
    createContext: () => new AudioContext(),
    async loadSound(id) {
      const loaded = await assets.loadAudio(`sounds/${id}.wav`);
      return loaded.ok ? loaded.value : null;
    },
  });
  current = engine;

  const play = (id: UiSoundId): void => engine.playUi(id);
  const offs = wireUiSounds(bus, play);

  const onClick = (e: MouseEvent): void => {
    engine.noteGesture();
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('.wax-seal-button:not(:disabled):not([aria-disabled="true"])')) {
      play('wax-seal');
      return;
    }
    const opener = target?.closest('button[aria-haspopup="dialog"]');
    if (opener)
      play(opener.getAttribute('aria-expanded') === 'true' ? 'panel-close' : 'panel-open');
  };
  const onKey = (): void => engine.noteGesture();
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);

  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    for (const off of offs) off();
    engine.dispose();
    if (current === engine) current = null;
  };
}
