import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { Status } from '@hollowmere/shared';
import type { ClientEvents, EventBus } from '../bus';
import { useImageUrl } from './assets-context';
import {
  displayedStatus,
  INITIAL_STATUS_DISPLAY,
  nextMenuIndex,
  reduceStatusDisplay,
  STATUS_CONFIRM_TIMEOUT_MS,
  STATUS_OPTION_LIST,
  STATUS_OPTIONS,
} from './status-selector-state';

export function StatusIcon({ icon }: { icon: string }) {
  const url = useImageUrl(icon);
  return (
    <span
      aria-hidden="true"
      className="status-selector__icon"
      style={url === undefined ? undefined : { backgroundImage: url }}
    />
  );
}

/**
 * The presentational Status selector: one button that shows the current Status and opens a
 * menu of the 4 options (Req 21.1, 21.4, 21.5). Arrow keys, Home, and End move through the
 * menu, Enter or Space picks, and Escape closes it. `defaultOpen` is for static rendering.
 */
export function StatusSelectorView({
  status,
  onSelect,
  defaultOpen = false,
}: {
  status: Status;
  onSelect(status: Status): void;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const current = STATUS_OPTIONS[status];
  const currentIndex = STATUS_OPTION_LIST.findIndex((o) => o.status === status);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (open && !defaultOpen) items.current[currentIndex]?.focus();
    // Focus moves only when the menu opens.
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent): void => {
      if (root.current !== null && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    // Keep arrow keys from reaching the World's window-level movement keys.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    const focused = items.current.findIndex((el) => el === document.activeElement);
    const next = nextMenuIndex(
      focused < 0 ? currentIndex : focused,
      e.key,
      STATUS_OPTION_LIST.length,
    );
    if (next !== null) {
      e.preventDefault();
      items.current[next]?.focus();
    }
  };

  return (
    <div className="status-selector" ref={root}>
      {open && (
        <div
          id={menuId}
          className="status-selector__menu"
          role="menu"
          aria-label="Status"
          onKeyDown={onMenuKeyDown}
        >
          {STATUS_OPTION_LIST.map((option, i) => {
            const selected = option.status === status;
            return (
              <button
                key={option.status}
                ref={(el) => {
                  items.current[i] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                className="status-selector__option"
                data-status={option.status}
                data-selected={selected ? 'true' : 'false'}
                onClick={() => {
                  onSelect(option.status);
                  close(true);
                }}
              >
                <StatusIcon icon={option.icon} />
                <span className="status-selector__text">
                  <span className="status-selector__label">{option.label}</span>
                  <span className="status-selector__name">{option.name}</span>
                </span>
                <span aria-hidden="true" className="status-selector__check">
                  {selected ? '✓' : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <button
        ref={button}
        type="button"
        className="haunted-button media-controls__toggle status-selector__button"
        data-menu-item="status"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Status: ${current.label}`}
        title={`Status: ${current.label}`}
        data-status={status}
        onClick={() => setOpen((v) => !v)}
      >
        <StatusIcon icon={current.icon} />
        <span className="media-controls__state status-selector__current">{current.label}</span>
      </button>
    </div>
  );
}

/**
 * The Status selector wired to the bus: shows the local Status from `presence:local`, and
 * emits `status:set` on a pick. A pick shows at once and reverts to the server's value if
 * the server has not confirmed it within `STATUS_CONFIRM_TIMEOUT_MS`.
 */
export function StatusSelector({ bus }: { bus: EventBus<ClientEvents> }) {
  const [state, dispatch] = useReducer(reduceStatusDisplay, INITIAL_STATUS_DISPLAY);
  useEffect(
    () =>
      bus.on('presence:local', ({ presence }) =>
        dispatch({ type: 'server', status: presence.status }),
      ),
    [bus],
  );
  const pending = state.pending;
  useEffect(() => {
    if (pending === null) return;
    const timer = setTimeout(() => dispatch({ type: 'expire' }), STATUS_CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pending]);
  return (
    <StatusSelectorView
      status={displayedStatus(state)}
      onSelect={(status) => {
        dispatch({ type: 'choose', status });
        bus.emit('status:set', { status });
      }}
    />
  );
}
