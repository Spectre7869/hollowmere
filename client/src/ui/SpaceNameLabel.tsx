import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { candyHunt, type CandyHunt } from '../candy/candy-hunt';
import { getTouchOnly } from '../mode';
import { useSpaceName } from '../net/space-name-store';
import { CandyChip } from './CandyHunt';

/** The CSS variable that tells the toolbar where the Space name box ends (Req 60.9). */
export const SPACE_BOX_RIGHT_VAR = '--space-box-right';

/** How far from the World screen's left edge the box ends, in whole CSS pixels. */
export function spaceBoxRight(box: { right: number }, screen: { left: number }): number {
  return Math.max(0, Math.ceil(box.right - screen.left));
}

/**
 * The Space name and the Candy Hunt chip (Req 40.1, 59.3, 60.9). On laptops the box sits at
 * the bottom-left and publishes where it ends, so the toolbar starts to its right; on
 * touch-only devices the stylesheet moves it to the top-left and shows only the chip.
 */
export function SpaceNameLabelView({
  name,
  hunt = candyHunt,
  touchOnly = getTouchOnly(),
}: {
  name: string | null;
  hunt?: CandyHunt;
  touchOnly?: boolean;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const candies = useSyncExternalStore(hunt.subscribe, hunt.getSnapshot, hunt.getSnapshot).spots
    .length;
  const named = name !== null && name !== '';
  const shown = named || candies > 0;

  useLayoutEffect(() => {
    const box = ref.current;
    const screen = box?.closest<HTMLElement>('.world-screen') ?? null;
    if (box === null || screen === null || touchOnly) return;
    const publish = () =>
      screen.style.setProperty(
        SPACE_BOX_RIGHT_VAR,
        `${spaceBoxRight(box.getBoundingClientRect(), screen.getBoundingClientRect())}px`,
      );
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(box);
    window.addEventListener('resize', publish);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', publish);
      screen.style.removeProperty(SPACE_BOX_RIGHT_VAR);
    };
  }, [shown, touchOnly]);

  if (!shown) return null;
  return (
    <p ref={ref} className="world-space-name" title={named ? name : undefined}>
      {named && (
        <span className="world-space-name__text">
          <span className="visually-hidden">Space: </span>
          {name}
        </span>
      )}
      {/* Candy Hunt progress next to the Space name (Req 59.3). */}
      <CandyChip hunt={hunt} />
    </p>
  );
}

/** The Space name label in the World chrome, following `space:renamed`. */
export function SpaceNameLabel() {
  return <SpaceNameLabelView name={useSpaceName()} />;
}
