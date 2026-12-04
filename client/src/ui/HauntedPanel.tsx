import type { ReactNode, Ref } from 'react';
import { PanelHeader } from './PanelHeader';
import { useImageUrl } from './assets-context';

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;

/**
 * Haunted UI chrome panel: a flat parchment content area, a thin dark-wood border with an
 * oak-brown top-left highlight, and a generated iron corner ornament on each corner.
 */
export function HauntedPanel({
  title,
  titleId,
  wide = false,
  onClose,
  closeRef,
  step,
  children,
}: {
  title: string;
  titleId: string;
  /** Wider panel for screens with a preview beside the controls. */
  wide?: boolean;
  /** With it, the title sits in a header row with a "✕" close button (Req 60.4). */
  onClose?: () => void;
  closeRef?: Ref<HTMLButtonElement>;
  /** A small step label ("1 of 2") at the right of the title (Req 62.4). */
  step?: string;
  children: ReactNode;
}) {
  const tl = useImageUrl('ui/corner-iron-tl.png');
  const tr = useImageUrl('ui/corner-iron-tr.png');
  const bl = useImageUrl('ui/corner-iron-bl.png');
  const br = useImageUrl('ui/corner-iron-br.png');
  const images = { tl, tr, bl, br };
  return (
    <section
      className={wide ? 'haunted-panel haunted-panel--wide' : 'haunted-panel'}
      aria-labelledby={titleId}
    >
      {CORNERS.map((c) => (
        <span
          key={c}
          aria-hidden="true"
          className={`haunted-panel__corner haunted-panel__corner--${c}`}
          style={images[c] === undefined ? undefined : { backgroundImage: images[c] }}
        />
      ))}
      {onClose === undefined && step !== undefined ? (
        <div className="panel-header">
          <h1 id={titleId} className="haunted-panel__title">
            {title}
          </h1>
          <span className="panel-header__step">{step}</span>
        </div>
      ) : onClose === undefined ? (
        <h1 id={titleId} className="haunted-panel__title">
          {title}
        </h1>
      ) : (
        <PanelHeader title={title} titleId={titleId} onClose={onClose} closeRef={closeRef} />
      )}
      {children}
    </section>
  );
}
