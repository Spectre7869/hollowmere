import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import {
  clampOffset,
  moveDrag,
  naturalBox,
  startDrag,
  videoPosition,
  type DragState,
  type VideoPositionStore,
} from './video-position';

/**
 * Lets the Portrait_Bar be dragged anywhere on screen (Req 60.7). A press that moves more
 * than 6 px drags the bar instead of enlarging a frame, and the click after a drag is
 * swallowed. The bar stays inside the viewport, also after a resize or rotation, and its
 * offset is saved.
 */
export function MovablePortraitBar({
  children,
  store = videoPosition,
}: {
  children: ReactNode;
  store?: VideoPositionStore;
}) {
  const offset = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  const swallowClick = useRef(false);

  /** The offset clamped against the bar's current size and the viewport. */
  const clamped = (next: { x: number; y: number }) => {
    const el = ref.current;
    if (el === null || typeof window === 'undefined') return next;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return next;
    const natural = naturalBox(r, store.getSnapshot());
    return clampOffset(next, natural, { width: window.innerWidth, height: window.innerHeight });
  };

  useEffect(() => {
    const onResize = () => store.set(clamped(store.getSnapshot()));
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // `clamped` reads only refs and the store, so the store is the only dependency.
  }, [store]);

  const end = () => {
    if (drag.current?.dragging === true) swallowClick.current = true;
    drag.current = null;
  };

  return (
    <div
      ref={ref}
      className="portrait-mover"
      style={
        offset.x === 0 && offset.y === 0
          ? undefined
          : { transform: `translate(${offset.x}px, ${offset.y}px)` }
      }
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        drag.current = startDrag(e.pointerId, e.clientX, e.clientY, store.getSnapshot());
      }}
      onPointerMove={(e) => {
        const state = drag.current;
        if (state === null || state.pointerId !== e.pointerId) return;
        const step = moveDrag(state, e.clientX, e.clientY);
        if (step.offset === null) return;
        if (!state.dragging) e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = step.state;
        store.set(clamped(step.offset));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        // The click that ends a drag must not enlarge a frame.
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}
