import { useEffect, useSyncExternalStore } from 'react';
import type { ClientEvents, EventBus } from '../bus';
import type { MediaSnapshot } from '../media/media-controller';
import { getTouchOnly } from '../mode';
import { movementSetting, type MovementSettingStore } from '../settings';
import { joystickVisible } from './Joystick';
import {
  cardText,
  currentCard,
  tutorial,
  TUTORIAL_SKIP_LABEL,
  type TutorialStep,
  type TutorialStore,
} from './tutorial-state';

/** One tutorial card: the hint and its Skip button. */
export function TutorialCardView({
  step,
  text,
  onSkip,
}: {
  step: TutorialStep;
  text: string;
  onSkip(step: TutorialStep): void;
}) {
  return (
    <div className="tutorial-card" role="status" aria-live="polite" data-step={step}>
      <p className="tutorial-card__text">{text}</p>
      <button
        type="button"
        className="haunted-button tutorial-card__skip"
        onClick={() => onSkip(step)}
      >
        {TUTORIAL_SKIP_LABEL}
      </button>
    </div>
  );
}

/** The parts of the media controller the tutorial watches. */
export interface TutorialMediaSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): MediaSnapshot;
}

/**
 * The first-visit tutorial (Req 58.11): the first card not yet done, above the toolbar
 * (and above the Joystick when it shows). Walking 3 Tiles, opening People, and a connected
 * call complete their cards whichever card is showing.
 */
export function Tutorial({
  bus,
  peopleOpen,
  media,
  store = tutorial,
  movement = movementSetting,
  touchOnly = getTouchOnly(),
}: {
  bus: EventBus<ClientEvents>;
  peopleOpen: boolean;
  media: TutorialMediaSource | null;
  store?: TutorialStore;
  movement?: MovementSettingStore;
  touchOnly?: boolean;
}) {
  const done = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const setting = useSyncExternalStore(
    movement.subscribe,
    movement.getSnapshot,
    movement.getSnapshot,
  );
  useEffect(() => bus.on('movement:step', () => store.stepWalked()), [bus, store]);
  useEffect(() => {
    if (peopleOpen) store.complete('people');
  }, [peopleOpen, store]);
  useEffect(() => {
    if (media === null) return;
    const check = () => {
      if (media.getSnapshot().peers.some((p) => p.connected)) store.complete('talk');
    };
    check();
    return media.subscribe(check);
  }, [media, store]);
  const step = currentCard(done);
  if (step === null) return null;
  return (
    <TutorialCardView
      step={step}
      text={cardText(step, joystickVisible(touchOnly, setting), touchOnly)}
      onSkip={(s) => store.complete(s)}
    />
  );
}
