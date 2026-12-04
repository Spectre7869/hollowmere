/**
 * Outside presses close a panel (Req 60.4). A press on the toolbar button that opened the
 * panel (any `[aria-expanded="true"]` control) is not outside, so that button still toggles
 * it. Side panels pass `touchOnly`, so only a finger tap outside closes them and a mouse
 * click on the World to walk keeps them open.
 */
import { useEffect, useRef, type RefObject } from 'react';

export interface OutsidePress {
  /** The press landed inside the panel. */
  inside: boolean;
  /** The press landed on an expanded control: the panel's own toggle. */
  onOpener: boolean;
  /** `PointerEvent.pointerType`: `mouse`, `pen`, or `touch`. */
  pointerType: string;
}

/** True when the press should close the panel. */
export function closesPanel(press: OutsidePress, touchOnly: boolean): boolean {
  if (press.inside || press.onOpener) return false;
  return !touchOnly || press.pointerType === 'touch';
}

/** Where a press landed, relative to the panel `root`. */
export function describePress(
  root: Pick<Element, 'contains'> | null,
  target: unknown,
  pointerType: string,
): OutsidePress {
  const node = typeof target === 'object' && target !== null ? (target as Node) : null;
  const inside = root !== null && node !== null && root.contains(node);
  const closest = (target as Partial<Pick<Element, 'closest'>> | null)?.closest;
  const onOpener =
    typeof closest === 'function' && closest.call(target, '[aria-expanded="true"]') !== null;
  return { inside, onOpener, pointerType };
}

/** Closes the panel at `ref` on an outside press while `enabled`. */
export function useDismiss(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  { enabled = true, touchOnly = false }: { enabled?: boolean; touchOnly?: boolean } = {},
): void {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (!enabled) return;
    const onPress = (e: PointerEvent) => {
      const press = describePress(ref.current, e.target, e.pointerType);
      if (closesPanel(press, touchOnly)) latest.current();
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [ref, enabled, touchOnly]);
}
