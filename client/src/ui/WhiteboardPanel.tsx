import { WHITEBOARD_TEXT_RULE_MESSAGE } from '@hollowmere/shared';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ClientEvents, EventBus } from '../bus';
import { drawBoard, type DraftStroke } from '../whiteboard/board-canvas';
import { WhiteboardClient, type WhiteboardView } from '../whiteboard/whiteboard-client';
import {
  appendPoint,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  ERASER_RADIUS,
  PEN_COLORS,
  STROKE_WIDTH,
  type PenColor,
} from '../whiteboard/whiteboard-model';
import { HauntedPanel } from './HauntedPanel';
import { WaxSealButton } from './WaxSealButton';

export const WHITEBOARD_TITLE = 'Chalkboard';
export const WHITEBOARD_NOT_SYNCING_MESSAGE =
  'Changes are not syncing. Your edits stay here and will be sent when the connection returns.';
export const WHITEBOARD_CLOSE_LABEL = 'Close';
export const WHITEBOARD_ADD_TEXT_LABEL = 'Add text';
export const WHITEBOARD_PLACE_HINT = 'Click the board where the text should go.';

type Tool = 'pen' | 'eraser' | 'text';
const TOOLS: readonly { id: Tool; label: string }[] = [
  { id: 'pen', label: 'Pen' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'text', label: 'Text' },
];

const IDLE_VIEW: WhiteboardView = { notSyncing: false, notice: null };
const noopSubscribe = (): (() => void) => () => undefined;

/** Pointer position in board pixels. */
function boardPoint(canvas: HTMLCanvasElement, e: { clientX: number; clientY: number }) {
  const rect = canvas.getBoundingClientRect();
  const sx = rect.width === 0 ? 1 : BOARD_WIDTH / rect.width;
  const sy = rect.height === 0 ? 1 : BOARD_HEIGHT / rect.height;
  return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
}

/**
 * One open Chalkboard Whiteboard (Req 25): freehand pen strokes, stroke erase, and text
 * items on a `bone-white` board in a `chrome` frame. The board is the shared Yjs replica
 * held by `WhiteboardClient`; it redraws on every change, local or remote. The panel never
 * touches media, so calls stay active (Req 25.6).
 */
export function WhiteboardPanel({
  chalkboardId,
  bus,
  isConnected,
  onClose,
}: {
  chalkboardId: string;
  bus: EventBus<ClientEvents>;
  /** Whether the SpaceRoom connection is up now; read when the board starts. */
  isConnected: () => boolean;
  onClose(): void;
}) {
  const [client, setClient] = useState<WhiteboardClient | null>(null);
  // Read once at start: later changes arrive through `net:connection`, which the client follows.
  const connectedNow = useRef(isConnected);
  useEffect(() => {
    const c = new WhiteboardClient({ chalkboardId, bus, connected: connectedNow.current() });
    c.start();
    setClient(c);
    return () => {
      c.stop();
      setClient(null);
    };
  }, [chalkboardId, bus]);

  const view = useSyncExternalStore(
    client?.subscribe ?? noopSubscribe,
    client?.getView ?? (() => IDLE_VIEW),
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draft = useRef<DraftStroke | null>(null);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<PenColor>('void-black');
  const [textAt, setTextAt] = useState<{ x: number; y: number } | null>(null);
  const [text, setText] = useState('');
  const [textError, setTextError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);

  const redraw = (): void => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || client === null) return;
    drawBoard(ctx, client.board.snapshot(), draft.current);
  };
  const redrawRef = useRef(redraw);
  redrawRef.current = redraw;

  useEffect(() => {
    if (client === null) return;
    redrawRef.current();
    return client.board.onChange(() => redrawRef.current());
  }, [client]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas || client === null || e.button !== 0) return;
    const { x, y } = boardPoint(canvas, e);
    if (tool === 'text') {
      setTextAt({ x, y });
      setTextError(null);
      return;
    }
    canvas.setPointerCapture?.(e.pointerId);
    if (tool === 'eraser') {
      client.board.eraseAt(x, y, ERASER_RADIUS);
      draft.current = { color, width: 0, points: [] };
      return;
    }
    draft.current = { color, width: STROKE_WIDTH, points: appendPoint([], x, y) };
    redraw();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    const current = draft.current;
    if (!canvas || client === null || current === null) return;
    const { x, y } = boardPoint(canvas, e);
    if (tool === 'eraser') {
      client.board.eraseAt(x, y, ERASER_RADIUS);
      return;
    }
    const points = appendPoint(current.points, x, y);
    if (points === current.points) return;
    draft.current = { ...current, points };
    redraw();
  };

  const finishStroke = (): void => {
    const current = draft.current;
    draft.current = null;
    if (current === null || client === null) return;
    if (tool === 'pen') client.board.addStroke(current.color, current.width, current.points);
    redraw();
  };

  const onSubmitText = (e: FormEvent): void => {
    e.preventDefault();
    if (client === null || textAt === null) return;
    const result = client.board.addText(textAt.x, textAt.y, color, text);
    if (!result.ok) {
      // Nothing is added to the shared drawing; the User sees the length rule (Req 25.7).
      setTextError(WHITEBOARD_TEXT_RULE_MESSAGE);
      return;
    }
    setText('');
    setTextError(null);
    setTextAt(null);
  };

  const titleId = `whiteboard-title-${chalkboardId}`;
  const errorId = `whiteboard-text-error-${chalkboardId}`;
  return (
    <div className="whiteboard-panel" role="dialog" aria-labelledby={titleId}>
      <HauntedPanel title={WHITEBOARD_TITLE} titleId={titleId} wide>
        <div className="whiteboard-panel__toolbar">
          <div className="whiteboard-panel__group" role="group" aria-label="Tool">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="haunted-button whiteboard-panel__tool"
                aria-pressed={tool === t.id}
                onClick={() => {
                  setTool(t.id);
                  if (t.id !== 'text') setTextAt(null);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="whiteboard-panel__group" role="group" aria-label="Color">
            {PEN_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`whiteboard-panel__swatch whiteboard-panel__swatch--${c.id}`}
                aria-pressed={color === c.id}
                aria-label={c.label}
                title={c.label}
                onClick={() => setColor(c.id)}
              />
            ))}
          </div>
          <button type="button" className="haunted-button" onClick={onClose} ref={closeRef}>
            {WHITEBOARD_CLOSE_LABEL}
          </button>
        </div>
        {view.notSyncing && (
          <p className="whiteboard-panel__syncing" role="status">
            {WHITEBOARD_NOT_SYNCING_MESSAGE}
          </p>
        )}
        {view.notice !== null && (
          <p className="whiteboard-panel__notice" role="alert">
            {view.notice}
          </p>
        )}
        <canvas
          ref={canvasRef}
          className={`whiteboard-panel__board whiteboard-panel__board--${tool}`}
          width={BOARD_WIDTH}
          height={BOARD_HEIGHT}
          aria-label="Shared whiteboard"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onLostPointerCapture={finishStroke}
        />
        {tool === 'text' && (
          <form className="whiteboard-panel__text" onSubmit={onSubmitText} noValidate>
            <label className="haunted-form__label" htmlFor={`whiteboard-text-${chalkboardId}`}>
              Text
            </label>
            <input
              id={`whiteboard-text-${chalkboardId}`}
              className="haunted-form__input whiteboard-panel__input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={textError !== null}
              aria-describedby={textError !== null ? errorId : undefined}
              placeholder={textAt === null ? WHITEBOARD_PLACE_HINT : ''}
            />
            <WaxSealButton type="submit" disabled={textAt === null}>
              {WHITEBOARD_ADD_TEXT_LABEL}
            </WaxSealButton>
            {textAt === null && <p className="whiteboard-panel__hint">{WHITEBOARD_PLACE_HINT}</p>}
            {textError !== null && (
              <p id={errorId} className="haunted-form__error" role="alert">
                {textError}
              </p>
            )}
          </form>
        )}
      </HauntedPanel>
    </div>
  );
}
