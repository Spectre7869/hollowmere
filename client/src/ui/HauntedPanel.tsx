import type { ReactNode } from 'react';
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
  children,
}: {
  title: string;
  titleId: string;
  /** Wider panel for screens with a preview beside the controls. */
  wide?: boolean;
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
      <h1 id={titleId} className="haunted-panel__title">
        {title}
      </h1>
      {children}
    </section>
  );
}
