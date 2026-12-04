import type { Ref } from 'react';

/** The text of every panel close button (Req 60.4). */
export const CLOSE_GLYPH = '✕';

/** The accessible name of a panel's close button. */
export function closeLabel(title: string): string {
  return `Close ${title}`;
}

/**
 * A panel's header row (Req 60.4): its title, then a 44x44 "✕" close button at the top
 * right. The row is sticky, so it stays visible while the panel content scrolls.
 */
export function PanelHeader({
  title,
  titleId,
  level = 1,
  titleClassName = 'haunted-panel__title',
  onClose,
  closeRef,
}: {
  title: string;
  titleId: string;
  level?: 1 | 2;
  titleClassName?: string;
  onClose(): void;
  closeRef?: Ref<HTMLButtonElement>;
}) {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <div className="panel-header">
      <Heading id={titleId} className={titleClassName}>
        {title}
      </Heading>
      <button
        ref={closeRef}
        type="button"
        className="haunted-button panel-header__close"
        aria-label={closeLabel(title)}
        title={closeLabel(title)}
        onClick={onClose}
      >
        {CLOSE_GLYPH}
      </button>
    </div>
  );
}
