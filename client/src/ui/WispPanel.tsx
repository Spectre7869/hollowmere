import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ClientEvents, EventBus } from '../bus';
import { candyHunt, type CandyHunt } from '../candy/candy-hunt';
import { FortuneDeck } from '../game/fortune';
import { WISP_ID, wispMemory, type WispStore } from '../game/wisp';
import { HauntedPanel } from './HauntedPanel';
import { tutorial, type TutorialStore } from './tutorial-state';
import { useDismiss } from './use-dismiss';
import {
  BYE_LINE,
  candyTip,
  TOUR_END,
  TOUR_LENGTH,
  TOUR_PAGES,
  tourStep,
  TUTORIAL_RESET_LINE,
  WISP_JOKES,
  WISP_OPTION_LABELS,
  WISP_TITLE,
  wispGreeting,
  wispOptions,
  type WispOption,
  type WispView,
} from './wisp-dialogue';

/** The dialogue panel (Req 63.3, 63.4): Wisp's line and large option buttons, or a tour page. */
export function WispPanelView({
  view,
  options,
  onOption,
  onTour,
  onClose,
}: {
  view: WispView;
  options: readonly WispOption[];
  onOption(option: WispOption): void;
  onTour(action: 'next' | 'back'): void;
  onClose(): void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);
  useDismiss(rootRef, onClose);
  return (
    <div
      ref={rootRef}
      className="settings-panel wisp-panel"
      role="dialog"
      aria-labelledby="wisp-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <HauntedPanel title={WISP_TITLE} titleId="wisp-title" onClose={onClose} closeRef={closeRef}>
        {view.screen === 'menu' ? (
          <>
            <p className="wisp-panel__line" aria-live="polite">
              {view.line}
            </p>
            <ul className="wisp-panel__options">
              {options.map((option) => (
                <li key={option}>
                  <button
                    type="button"
                    className="haunted-button wisp-option"
                    data-option={option}
                    onClick={() => onOption(option)}
                  >
                    {WISP_OPTION_LABELS[option]}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="wisp-panel__step">
              Page {view.page + 1} of {TOUR_LENGTH}
            </p>
            <p className="wisp-panel__line" aria-live="polite">
              {TOUR_PAGES[view.page]}
            </p>
            {view.page === TOUR_LENGTH - 1 && <p className="wisp-panel__line">{TOUR_END}</p>}
            <div className="wisp-panel__tour">
              <button
                type="button"
                className="haunted-button wisp-option"
                data-tour="back"
                onClick={() => onTour('back')}
              >
                Back
              </button>
              <button
                type="button"
                className="haunted-button wisp-option"
                data-tour="next"
                onClick={() => onTour('next')}
              >
                {view.page === TOUR_LENGTH - 1 ? 'Done' : 'Next'}
              </button>
            </div>
          </>
        )}
      </HauntedPanel>
    </div>
  );
}

/**
 * Opens Wisp's dialogue when the local User talks to her (`interact:open` for Wisp), and
 * remembers the first talk (Req 63.2, 63.3). Closing emits `interact:close` for her, so X
 * can open it again. "Who's here?" opens the People_Panel; "Bye" leaves her goodbye as a
 * letter.
 */
export function WispHost({
  bus,
  name,
  onOpenPeople,
  hunt = candyHunt,
  tutorialStore = tutorial,
  memory = wispMemory,
}: {
  bus: EventBus<ClientEvents>;
  name: string;
  onOpenPeople(): void;
  hunt?: CandyHunt;
  tutorialStore?: TutorialStore;
  memory?: WispStore;
}) {
  const visited = useSyncExternalStore(memory.subscribe, memory.getSnapshot, memory.getSnapshot);
  const [view, setView] = useState<WispView | null>(null);
  const jokes = useRef(new FortuneDeck(Math.random, WISP_JOKES));
  const nameRef = useRef(name);
  nameRef.current = name;

  useEffect(() => {
    const offs = [
      bus.on('interact:open', ({ type }) => {
        if (type !== 'wisp') return;
        // The greeting depends on whether this is the first talk; then it is remembered.
        setView({ screen: 'menu', line: wispGreeting(nameRef.current, memory.getSnapshot()) });
        memory.markVisited();
      }),
      // The World closes object panels too (Escape while the World has focus).
      bus.on('interact:close', ({ objectId }) => {
        if (objectId === WISP_ID) setView(null);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [bus, memory]);

  if (view === null) return null;
  const close = () => {
    setView(null);
    bus.emit('interact:close', { objectId: WISP_ID });
  };
  const say = (line: string) => setView({ screen: 'menu', line });
  const choose = (option: WispOption) => {
    switch (option) {
      case 'tour':
        setView({ screen: 'tour', page: 0 });
        return;
      case 'people':
        close();
        onOpenPeople();
        return;
      case 'candy':
        say(candyTip(hunt.getSnapshot()));
        return;
      case 'joke':
        say(jokes.current.draw());
        return;
      case 'tutorial':
        tutorialStore.reset();
        say(TUTORIAL_RESET_LINE);
        return;
      case 'bye':
        bus.emit('world:notice', { message: BYE_LINE });
        close();
        return;
    }
  };
  const tour = (action: 'next' | 'back') => {
    if (view.screen !== 'tour') return;
    const page = tourStep(view.page, action);
    if (page === null) say(wispGreeting(nameRef.current, true));
    else setView({ screen: 'tour', page });
  };
  return (
    <WispPanelView
      view={view}
      options={wispOptions(visited)}
      onOption={choose}
      onTour={tour}
      onClose={close}
    />
  );
}
