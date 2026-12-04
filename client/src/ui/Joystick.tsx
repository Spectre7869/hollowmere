import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { ClientEvents, EventBus } from '../bus';
import { getTouchOnly } from '../mode';
import {
  joystickSize,
  JOYSTICK_SIZE_PX,
  movementSetting,
  type ChoiceSettingStore,
  type JoystickSize,
  type MovementSettingStore,
} from '../settings';
import { useImageUrl } from './assets-context';
import { floatingBase, JoystickDriver, knobOffset } from './joystick-state';

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;

/** The floating Joystick is used on touch-only devices in Joystick mode (Req 62.1). */
export function joystickVisible(touchOnly: boolean, setting: 'joystick' | 'tap'): boolean {
  return touchOnly && setting === 'joystick';
}

/** The parchment base with iron corners and the round knob, at `left`/`top` (Req 62.2). */
export function JoystickView({
  left,
  top,
  size,
  knob,
}: {
  left: number;
  top: number;
  size: JoystickSize;
  knob: { x: number; y: number };
}) {
  const tl = useImageUrl('ui/corner-iron-tl.png');
  const tr = useImageUrl('ui/corner-iron-tr.png');
  const bl = useImageUrl('ui/corner-iron-bl.png');
  const br = useImageUrl('ui/corner-iron-br.png');
  const corners = { tl, tr, bl, br };
  return (
    <div
      className="joystick"
      data-testid="joystick"
      aria-hidden="true"
      data-size={size}
      style={{ left, top }}
    >
      {CORNERS.map((c) => (
        <span
          key={c}
          className={`haunted-panel__corner haunted-panel__corner--${c}`}
          style={corners[c] === undefined ? undefined : { backgroundImage: corners[c] }}
        />
      ))}
      <span
        className="joystick__knob"
        style={{ transform: `translate(-50%, -50%) translate(${knob.x}px, ${knob.y}px)` }}
      />
    </div>
  );
}

interface Touch {
  pointerId: number;
  centerX: number;
  centerY: number;
}

/**
 * The floating Joystick (Req 62.1, 62.2). In Joystick mode, a touch that starts on the
 * World (`surface`, the game canvas host, which no UI covers) shows the Joystick centered
 * under the finger; dragging holds the nearest arrow key through `movement:key`, as the
 * keyboard would; lifting the finger, a cancelled touch, a lost window focus, or leaving
 * Joystick mode hides it and lets go of the key.
 *
 * It is hidden from assistive technology: it only repeats the arrow keys.
 */
export function Joystick({
  bus,
  surface,
  store = movementSetting,
  size: sizeStore = joystickSize,
  touchOnly = getTouchOnly(),
}: {
  bus: EventBus<ClientEvents>;
  /** Where a touch starts the Joystick: the World canvas host. */
  surface: RefObject<HTMLElement | null>;
  store?: MovementSettingStore;
  /** Small, Medium, or Large (Req 60.5): 96, 120, or 144 px. */
  size?: ChoiceSettingStore<JoystickSize>;
  touchOnly?: boolean;
}) {
  const setting = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const size = useSyncExternalStore(
    sizeStore.subscribe,
    sizeStore.getSnapshot,
    sizeStore.getSnapshot,
  );
  const enabled = joystickVisible(touchOnly, setting);
  const driver = useRef<JoystickDriver | null>(null);
  driver.current ??= new JoystickDriver((key, pressed) =>
    bus.emit('movement:key', { key, pressed }),
  );
  const [touch, setTouch] = useState<Touch | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  useEffect(() => {
    const el = surface.current;
    if (!enabled || el === null) return;
    let current: Touch | null = null;
    const release = () => {
      current = null;
      driver.current?.release();
      setTouch(null);
      setKnob({ x: 0, y: 0 });
    };
    const onDown = (e: PointerEvent) => {
      if (current !== null || e.pointerType === 'mouse') return;
      current = { pointerId: e.pointerId, centerX: e.clientX, centerY: e.clientY };
      setTouch(current);
      setKnob({ x: 0, y: 0 });
    };
    const onMove = (e: PointerEvent) => {
      if (current === null || e.pointerId !== current.pointerId) return;
      const radius = JOYSTICK_SIZE_PX[sizeRef.current] / 2;
      const dx = e.clientX - current.centerX;
      const dy = e.clientY - current.centerY;
      driver.current?.move(dx, dy, radius);
      setKnob(knobOffset(dx, dy, radius));
    };
    const onUp = (e: PointerEvent) => {
      if (current !== null && e.pointerId === current.pointerId) release();
    };
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', release);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', release);
      release();
    };
  }, [enabled, surface]);

  if (!enabled || touch === null) return null;
  const base = floatingBase(touch.centerX, touch.centerY, JOYSTICK_SIZE_PX[size]);
  return <JoystickView left={base.left} top={base.top} size={size} knob={knob} />;
}
