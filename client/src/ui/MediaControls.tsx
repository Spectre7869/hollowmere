import { useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PanelHeader } from './PanelHeader';
import { useDismiss } from './use-dismiss';
import type { InputKind, MediaKind } from '../arrival/mirror-state';
import type { MediaSnapshot } from '../media/media-controller';
import { getMode } from '../mode';
import { useHasPermission } from '../net/role-store';
import { useImageUrl } from './assets-context';
import {
  runShareAction,
  SHARE_ICON,
  shareControlView,
  type ShareControlView,
} from './share-control-state';

/** The parts of the media controller the World chrome uses. */
export interface MediaControlsSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): MediaSnapshot;
  toggle(kind: InputKind): void;
  selectDevice(kind: MediaKind, deviceId: string): void;
  startScreenShare(): void;
  stopScreenShare(): void;
}

/**
 * The screen share control (Req 52.1, 52.3, 52.11): the screen-share icon, then the state
 * text. While sharing, a `wax-red` dot on a `bone` ring sits on the icon.
 */
function ShareButton({ view, onClick }: { view: ShareControlView; onClick(): void }) {
  const icon = useImageUrl(SHARE_ICON);
  return (
    <button
      type="button"
      className="haunted-button media-controls__toggle share-control"
      data-menu-item="share"
      data-share-state={view.state}
      aria-pressed={view.pressed}
      aria-label={view.ariaLabel}
      title={view.text}
      disabled={view.disabled}
      onClick={onClick}
    >
      <span
        aria-hidden="true"
        className="device-toggle__icon share-control__icon"
        style={icon === undefined ? undefined : { backgroundImage: icon }}
      >
        {view.dot && <span className="share-control__dot" />}
      </span>
      <span className="media-controls__state share-control__text" aria-live="polite">
        {view.text}
      </span>
    </button>
  );
}

const LABELS: Readonly<Record<MediaKind, string>> = {
  camera: 'Camera',
  microphone: 'Microphone',
  speaker: 'Speaker',
};

const ICONS: Readonly<Record<InputKind, { on: string; off: string }>> = {
  camera: { on: 'icons/camera-on.png', off: 'icons/camera-off.png' },
  microphone: { on: 'icons/mic-on.png', off: 'icons/mic-off.png' },
};

/** Label of a mic or camera button while voice and video are unavailable (Req 57.11). */
export const MEDIA_OFF_HINT = 'Voice and video are unavailable.';

function ToggleButton({
  kind,
  on: requested,
  unavailable = false,
  onToggle,
}: {
  kind: InputKind;
  on: boolean;
  /** Media is off or failed: show "Off" and disable the button (Req 57.11). */
  unavailable?: boolean;
  onToggle(kind: InputKind): void;
}) {
  const on = requested && !unavailable;
  const icon = useImageUrl(on ? ICONS[kind].on : ICONS[kind].off);
  const label = `${LABELS[kind]} ${on ? 'on' : 'off'}`;
  return (
    <button
      type="button"
      className="haunted-button media-controls__toggle"
      data-kind={kind}
      aria-pressed={on}
      aria-label={
        unavailable ? `${label}. ${MEDIA_OFF_HINT}` : `${label}. Turn ${on ? 'off' : 'on'}.`
      }
      title={label}
      disabled={unavailable}
      onClick={() => onToggle(kind)}
    >
      <span
        aria-hidden="true"
        className="device-toggle__icon"
        style={icon === undefined ? undefined : { backgroundImage: icon }}
      />
      <span className="media-controls__state">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

function DeviceSelect({
  kind,
  snapshot,
  onSelect,
}: {
  kind: MediaKind;
  snapshot: MediaSnapshot;
  onSelect(kind: MediaKind, id: string): void;
}) {
  const id = useId();
  const list = snapshot.devices[kind];
  return (
    <div className="media-devices__field">
      <label className="haunted-form__label" htmlFor={id}>
        {LABELS[kind]}
      </label>
      <select
        id={id}
        className="haunted-form__input"
        data-kind={kind}
        value={snapshot.selected[kind] ?? ''}
        disabled={list.length === 0}
        onChange={(e) => onSelect(kind, e.target.value)}
      >
        {list.length === 0 && <option value="">None found</option>}
        {list.every((d) => d.id !== snapshot.selected[kind]) && list.length > 0 && (
          <option value={snapshot.selected[kind] ?? ''}>Default</option>
        )}
        {list.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export const DEVICES_TITLE = 'Devices';

/**
 * The Devices panel (Req 16.3, 60.4): a header row with "✕", the device lists, and Escape
 * or a press outside closes it.
 */
export function DevicesPanel({
  id,
  onClose,
  children,
}: {
  id: string;
  onClose(): void;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const titleId = `${id}-title`;
  useDismiss(rootRef, onClose);
  return (
    <div
      ref={rootRef}
      id={id}
      className="media-devices"
      role="group"
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <PanelHeader
        title={DEVICES_TITLE}
        titleId={titleId}
        level={2}
        titleClassName="media-devices__title"
        onClose={onClose}
      />
      {children}
    </div>
  );
}

/** The presentational mic, camera, and device controls for a media snapshot. */
export function MediaControlsView({
  snapshot,
  onToggle,
  onSelect,
  share = null,
  onShare,
  children,
}: {
  snapshot: MediaSnapshot;
  onToggle(kind: InputKind): void;
  onSelect(kind: MediaKind, id: string): void;
  /** The screen share control, or null when it is hidden (Guests, basic mode). */
  share?: ShareControlView | null;
  onShare?(): void;
  /** More World chrome buttons in the same toolbar, such as the chat button. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const settings = useImageUrl('icons/settings.png');
  const unavailable = snapshot.availability === 'unavailable';
  return (
    <div className="media-controls" role="toolbar" aria-label="Microphone and camera">
      {open && (
        <DevicesPanel id={panelId} onClose={() => setOpen(false)}>
          <DeviceSelect kind="microphone" snapshot={snapshot} onSelect={onSelect} />
          <DeviceSelect kind="camera" snapshot={snapshot} onSelect={onSelect} />
          <DeviceSelect kind="speaker" snapshot={snapshot} onSelect={onSelect} />
        </DevicesPanel>
      )}
      <ToggleButton
        kind="microphone"
        on={snapshot.microphone.on}
        unavailable={unavailable}
        onToggle={onToggle}
      />
      <ToggleButton
        kind="camera"
        on={snapshot.camera.on}
        unavailable={unavailable}
        onToggle={onToggle}
      />
      {share !== null && <ShareButton view={share} onClick={() => onShare?.()} />}
      <button
        type="button"
        className="haunted-button media-controls__toggle"
        data-menu-item="devices"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Devices"
        title="Devices"
        onClick={() => setOpen((v) => !v)}
      >
        <span
          aria-hidden="true"
          className="device-toggle__icon"
          style={settings === undefined ? undefined : { backgroundImage: settings }}
        />
        <span className="media-controls__state">Devices</span>
      </button>
      {children}
    </div>
  );
}

/** Mic and camera toggles and device selection in the World chrome (Req 16.1–16.3). */
export function MediaControls({
  media,
  children,
}: {
  media: MediaControlsSource;
  children?: ReactNode;
}) {
  const snapshot = useSyncExternalStore(media.subscribe, media.getSnapshot, media.getSnapshot);
  const canShare = useHasPermission('screen.share');
  // The audience is the latest desired peer set (`media:peers`); the snapshot holds one
  // entry per desired peer, so a DND sharer with an empty set sees N = 0 (Req 52.7).
  const share = shareControlView({
    canShare,
    mode: getMode(),
    sharing: snapshot.sharing,
    starting: snapshot.shareStarting,
    supported: snapshot.shareSupported,
    audience: snapshot.peers.length,
  });
  return (
    <MediaControlsView
      snapshot={snapshot}
      onToggle={(kind) => media.toggle(kind)}
      onSelect={(kind, id) => media.selectDevice(kind, id)}
      share={share}
      onShare={() => runShareAction(share?.action ?? null, media)}
    >
      {children}
    </MediaControlsView>
  );
}
