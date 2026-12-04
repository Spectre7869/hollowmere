import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import type { ClientEvents, EventBus } from '../bus';
import { getTouchOnly } from '../mode';
import {
  joystickPosition,
  joystickSize,
  movementSetting,
  type ChoiceSettingStore,
  type JoystickPosition,
  type JoystickSize,
  type MovementSettingStore,
} from '../settings';
import { useImageUrl } from './assets-context';
import { JoystickDriver, knobOffset } from './joystick-state';

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;

/** Whether the Joystick shows: touch-only devices with the Joystick setting (Req 57.1, 57.5). */
export function joystickVisible(touchOnly: boolean, setting: 'joystick' | 'tap'): boolean {
  return touchOnly && setting === 'joystick';
}

/**
 * The on-screen Joystick (Req 57.1–57.6, 58.1, 58.2): a parchment base with iron corners
 * above the toolbar, at the chosen position, and a round iron knob that follows the drag. Dragging holds the nearest
 * arrow key through `movement:key`; letting go, a cancelled pointer, a lost window focus,
 * or hiding the Joystick releases it. Tapping the World still walks there (Req 57.6).
 *
 * It is hidden from assistive technology: it only repeats the arrow keys and tap-to-move,
 * which stay available.
 */
export function Joystick({
  bus,
  store = movementSetting,
  position: positionStore = joystickPosition,
  size: sizeStore = joystickSize,
  touchOnly = getTouchOnly(),
}: {
  bus: EventBus<ClientEvents>;
  store?: MovementSettingStore;
  /** Left, Middle, or Right above the toolbar (Req 58.2). */
  position?: ChoiceSettingStore<JoystickPosition>;
  /** Small, Medium, or Large (Req 60.5); the stylesheet maps it to 96, 120, or 144 px. */
  size?: ChoiceSettingStore<JoystickSize>;
  touchOnly?: boolean;
}) {
  const setting = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const position = useSyncExternalStore(
    positionStore.subscribe,
    positionStore.getSnapshot,
    positionStore.getSnapshot,
  );
  const size = useSyncExternalStore(
    sizeStore.subscribe,
    sizeStore.getSnapshot,
    sizeStore.getSnapshot,
  );
  const visible = joystickVisible(touchOnly, setting);
  const driver = useRef<JoystickDriver | null>(null);
  driver.current ??= new JoystickDriver((key, pressed) =>
    bus.emit('movement:key', { key, pressed }),
  );
  const pointer = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  // Faint until touched, full opacity while dragged (Req 58.2).
  const [active, setActive] = useState(false);
  const tl = useImageUrl('ui/corner-iron-tl.png');
  const tr = useImageUrl('ui/corner-iron-tr.png');
  const bl = useImageUrl('ui/corner-iron-bl.png');
  const br = useImageUrl('ui/corner-iron-br.png');
  const corners = { tl, tr, bl, br };

  const release = () => {
    pointer.current = null;
    driver.current?.release();
    setKnob({ x: 0, y: 0 });
    setActive(false);
  };

  // Hiding the Joystick (the setting changed) or leaving the World lets go of the key.
  useEffect(() => {
    if (!visible) return;
    const onBlur = () => release();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      release();
    };
    // `release` only touches refs and state setters, so `visible` is the only dependency.
  }, [visible]);

  if (!visible) return null;

  const track = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const radius = rect.width / 2;
    const dx = e.clientX - (rect.left + radius);
    const dy = e.clientY - (rect.top + rect.height / 2);
    driver.current?.move(dx, dy, radius);
    setKnob(knobOffset(dx, dy, radius));
  };

  return (
    <div
      className="joystick"
      data-testid="joystick"
      aria-hidden="true"
      data-position={position}
      data-size={size}
      data-active={active}
      onPointerDown={(e) => {
        if (pointer.current !== null) return;
        e.preventDefault();
        pointer.current = e.pointerId;
        setActive(true);
        e.currentTarget.setPointerCapture?.(e.pointerId);
        track(e);
      }}
      onPointerMove={(e) => {
        if (e.pointerId === pointer.current) track(e);
      }}
      onPointerUp={(e) => {
        if (e.pointerId === pointer.current) release();
      }}
      onPointerCancel={(e) => {
        if (e.pointerId === pointer.current) release();
      }}
      onLostPointerCapture={(e) => {
        if (e.pointerId === pointer.current) release();
      }}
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
