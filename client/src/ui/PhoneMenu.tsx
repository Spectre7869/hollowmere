import { useRef, useState } from 'react';
import { getTouchOnly } from '../mode';
import { useImageUrl } from './assets-context';
import { PanelHeader } from './PanelHeader';
import { useDismiss } from './use-dismiss';
import {
  availableItems,
  MENU_LABEL,
  menuTiles,
  type MenuItem,
  type MenuTile,
} from './phone-menu-state';

function TileIcon({ path }: { path: string }) {
  const url = useImageUrl(path);
  return (
    <span
      aria-hidden="true"
      className="device-toggle__icon phone-menu__icon"
      style={url === undefined ? undefined : { backgroundImage: url }}
    />
  );
}

/** The parchment sheet of large tiles above the toolbar (Req 60.3). */
export function PhoneMenuSheetView({
  tiles,
  onPick,
  onClose,
}: {
  tiles: readonly MenuTile[];
  onPick(item: MenuItem): void;
  onClose(): void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useDismiss(rootRef, onClose);
  return (
    <div
      ref={rootRef}
      className="menu-sheet"
      role="dialog"
      aria-labelledby="phone-menu-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <PanelHeader
        title={MENU_LABEL}
        titleId="phone-menu-title"
        level={2}
        titleClassName="menu-sheet__title"
        onClose={onClose}
      />
      <ul className="menu-sheet__tiles">
        {tiles.map((tile) => (
          <li key={tile.item}>
            <button
              type="button"
              className="haunted-button menu-sheet__tile"
              data-tile={tile.item}
              onClick={() => onPick(tile.item)}
            >
              <TileIcon path={tile.icon} />
              <span>{tile.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The phone toolbar's "Menu" button and its sheet (Req 60.3), on touch-only devices only.
 * Opening it lists the controls present in the toolbar now; a tile closes the sheet and
 * presses that control, which opens it as a laptop toolbar button would.
 */
export function PhoneMenu({ touchOnly = getTouchOnly() }: { touchOnly?: boolean }) {
  const [tiles, setTiles] = useState<MenuTile[] | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  if (!touchOnly) return null;
  const toolbar = () => button.current?.closest('.media-controls') ?? null;
  const open = () => {
    const targets = toolbar()?.querySelectorAll<HTMLButtonElement>('[data-menu-item]') ?? [];
    setTiles(menuTiles(availableItems(targets)));
  };
  const pick = (item: MenuItem) => {
    setTiles(null);
    toolbar()?.querySelector<HTMLButtonElement>(`[data-menu-item="${item}"]`)?.click();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="haunted-button media-controls__toggle phone-menu__button"
        aria-haspopup="dialog"
        aria-expanded={tiles !== null}
        aria-label={MENU_LABEL}
        title={MENU_LABEL}
        onClick={() => (tiles === null ? open() : setTiles(null))}
      >
        <span aria-hidden="true" className="phone-menu__glyph">
          ☰
        </span>
        <span className="media-controls__state">{MENU_LABEL}</span>
      </button>
      {tiles !== null && (
        <PhoneMenuSheetView
          tiles={tiles}
          onPick={pick}
          onClose={() => {
            setTiles(null);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
