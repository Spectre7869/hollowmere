import { useEffect, useRef } from 'react';
import { HauntedPanel } from './HauntedPanel';
import { SHORTCUT_LIST } from './shortcuts';
import { useDismiss } from './use-dismiss';

export const SHORTCUTS_TITLE = 'Keyboard shortcuts';

/**
 * The shortcuts card (Req 61.3): a parchment panel listing every shortcut. "✕", Escape, or
 * a press outside closes it. Its close button takes focus, so Escape works at once.
 */
export function ShortcutsCard({ onClose }: { onClose(): void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);
  useDismiss(rootRef, onClose);
  return (
    <div
      ref={rootRef}
      className="settings-panel shortcuts-panel"
      role="dialog"
      aria-labelledby="shortcuts-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <HauntedPanel
        title={SHORTCUTS_TITLE}
        titleId="shortcuts-title"
        onClose={onClose}
        closeRef={closeRef}
      >
        <dl className="shortcuts-list">
          {SHORTCUT_LIST.map((s) => (
            <div key={s.keys} className="shortcuts-list__row">
              <dt>
                <kbd>{s.keys}</kbd>
              </dt>
              <dd>{s.does}</dd>
            </div>
          ))}
        </dl>
      </HauntedPanel>
    </div>
  );
}
