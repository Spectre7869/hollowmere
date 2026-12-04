import { useEffect, useRef, useState } from 'react';
import type { ClientEvents, EventBus } from '../bus';
import { getTouchOnly } from '../mode';
import { useImageUrl } from './assets-context';
import { HauntedPanel } from './HauntedPanel';
import { useDismiss } from './use-dismiss';
import {
  canSharePostcard,
  drawPostcard,
  POSTCARD_CAPTION,
  POSTCARD_FILE_NAME,
  postcardLayout,
} from './postcard-layout';

export const POSTCARD_BUTTON_LABEL = 'Save a postcard';
/** The Ghost reaction icon, so the button is never mistaken for Camera (Req 60.10). */
export const POSTCARD_ICON = 'icons/reactions/ghost.png';
export const POSTCARD_PANEL_TITLE = 'Ghost Postcard';
export const POSTCARD_FAILED_MESSAGE = 'The postcard could not be made. Try again.';
/** How long to wait for the World_Renderer's snapshot. */
export const POSTCARD_TIMEOUT_MS = 3000;

/** The postcard panel: the preview, Download, Share when available, and Close. */
export function PostcardPanelView({
  url,
  canShare,
  onShare,
  onClose,
}: {
  url: string;
  canShare: boolean;
  onShare(): void;
  onClose(): void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useDismiss(rootRef, onClose);
  return (
    <div
      ref={rootRef}
      className="settings-panel postcard-panel"
      role="dialog"
      aria-labelledby="postcard-panel-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <HauntedPanel title={POSTCARD_PANEL_TITLE} titleId="postcard-panel-title" onClose={onClose}>
        <img className="postcard-panel__preview" src={url} alt={`Postcard: ${POSTCARD_CAPTION}`} />
        <div className="postcard-panel__actions">
          <a className="haunted-button" href={url} download={POSTCARD_FILE_NAME}>
            Download
          </a>
          {canShare && (
            <button type="button" className="haunted-button" onClick={onShare}>
              Share
            </button>
          )}
        </div>
      </HauntedPanel>
    </div>
  );
}

interface Made {
  url: string;
  file: File;
}

/** Composes the postcard PNG from a snapshot image; null when the browser cannot. */
async function makePostcard(image: HTMLImageElement, name: string): Promise<Made | null> {
  const layout = postcardLayout(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
  );
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return null;
  // Draw with the bundled fonts once they are ready, so the caption is not a fallback.
  await document.fonts?.ready.catch(() => undefined);
  drawPostcard(ctx, image, layout, name);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (blob === null) return null;
  return {
    url: URL.createObjectURL(blob),
    file: new File([blob], POSTCARD_FILE_NAME, { type: 'image/png' }),
  };
}

/**
 * The toolbar's postcard button (Req 59.5): asks the World_Renderer for a snapshot of the
 * World canvas on screen (`postcard:capture`), composes the postcard, and opens a panel
 * with Download and, on phones that can share files, Share.
 */
export function PostcardButton({ bus, name }: { bus: EventBus<ClientEvents>; name: string }) {
  const icon = useImageUrl(POSTCARD_ICON);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const nameRef = useRef(name);
  nameRef.current = name;

  // The object URL lives as long as the panel shows it.
  useEffect(() => {
    if (made === null) return;
    return () => URL.revokeObjectURL(made.url);
  }, [made]);

  const capture = () => {
    if (busy) return;
    setBusy(true);
    let done = false;
    const finish = (result: Made | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      off();
      setBusy(false);
      if (result === null) bus.emit('world:notice', { message: POSTCARD_FAILED_MESSAGE });
      else setMade(result);
    };
    const timer = setTimeout(() => finish(null), POSTCARD_TIMEOUT_MS);
    const off = bus.once('postcard:captured', ({ image }) => {
      void makePostcard(image, nameRef.current).then(finish, () => finish(null));
    });
    bus.emit('postcard:capture', {});
  };

  const close = () => {
    setMade(null);
    button.current?.focus();
  };
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const canShare = made !== null && canSharePostcard(nav, getTouchOnly(), made.file);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="haunted-button media-controls__toggle postcard-button"
        data-menu-item="postcard"
        aria-haspopup="dialog"
        aria-expanded={made !== null}
        aria-label={POSTCARD_BUTTON_LABEL}
        title={POSTCARD_BUTTON_LABEL}
        aria-busy={busy}
        disabled={busy}
        onClick={capture}
      >
        <span
          aria-hidden="true"
          className="device-toggle__icon"
          style={icon === undefined ? undefined : { backgroundImage: icon }}
        />
        <span className="media-controls__state">Postcard</span>
      </button>
      {made !== null && (
        <PostcardPanelView
          url={made.url}
          canShare={canShare}
          onShare={() => {
            void nav
              ?.share?.({ files: [made.file], title: POSTCARD_CAPTION })
              .catch(() => undefined);
          }}
          onClose={close}
        />
      )}
    </>
  );
}
