import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { HauntedPanel } from '../ui/HauntedPanel';
import { useImageUrl } from '../ui/assets-context';
import { WaxSealButton } from '../ui/WaxSealButton';
import { createWebAudio } from './mirror-audio';
import { createBrowserMirrorMedia, type MirrorMedia } from './mirror-media';
import {
  canToggle,
  isOn,
  mirrorMessages,
  type InputKind,
  type MediaKind,
  type MediaSelection,
  type MirrorState,
} from './mirror-state';

const KIND_LABELS: Readonly<Record<MediaKind, string>> = {
  camera: 'Camera',
  microphone: 'Microphone',
  speaker: 'Speaker',
};

const TOGGLE_ICONS: Readonly<Record<InputKind, { on: string; off: string }>> = {
  camera: { on: 'icons/camera-on.png', off: 'icons/camera-off.png' },
  microphone: { on: 'icons/mic-on.png', off: 'icons/mic-off.png' },
};

function DeviceSelect({
  kind,
  state,
  onSelect,
}: {
  kind: MediaKind;
  state: MirrorState;
  onSelect(kind: MediaKind, id: string): void;
}) {
  const id = useId();
  const list = state.devices[kind];
  return (
    <div className="mirror-device__select">
      <label className="haunted-form__label" htmlFor={id}>
        {KIND_LABELS[kind]}
      </label>
      <select
        id={id}
        className="haunted-form__input"
        data-kind={kind}
        value={state.selected[kind] ?? ''}
        disabled={list.length === 0}
        onChange={(e) => onSelect(kind, e.target.value)}
      >
        {list.length === 0 && <option value="">None found</option>}
        {list.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function DeviceToggle({
  kind,
  state,
  onToggle,
}: {
  kind: InputKind;
  state: MirrorState;
  onToggle(kind: InputKind): void;
}) {
  const on = isOn(state, kind);
  const icon = useImageUrl(on ? TOGGLE_ICONS[kind].on : TOGGLE_ICONS[kind].off);
  return (
    <button
      type="button"
      className="haunted-button device-toggle"
      data-kind={kind}
      aria-pressed={on}
      disabled={!canToggle(state, kind)}
      onClick={() => onToggle(kind)}
    >
      <span
        aria-hidden="true"
        className="device-toggle__icon"
        style={icon === undefined ? undefined : { backgroundImage: icon }}
      />
      {KIND_LABELS[kind]} {on ? 'on' : 'off'}
    </button>
  );
}

/** Microphone level meter; re-renders on its own at the meter rate (Req 4.2). */
function MicMeter({
  subscribe,
  getLevel,
  active,
}: {
  subscribe(listener: () => void): () => void;
  getLevel(): number;
  active: boolean;
}) {
  const level = useSyncExternalStore(subscribe, getLevel, () => 0);
  const percent = active ? Math.round(level * 100) : 0;
  return (
    <div
      className="mic-meter"
      role="meter"
      aria-label="Microphone level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <span className="mic-meter__fill" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** The camera preview inside the mirror frame (Req 4.1). */
function MirrorPreview({ stream }: { stream: MediaStream | null }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (el === null) return;
    el.srcObject = stream;
    if (stream !== null) void el.play().catch(() => undefined);
  }, [stream]);
  return (
    <div className="mirror-frame" data-testid="mirror-frame">
      <span aria-hidden="true" className="mirror-frame__crest" />
      <div className="mirror-frame__glass">
        {stream === null ? (
          <p className="mirror-frame__empty">Camera off</p>
        ) : (
          <video
            ref={video}
            className="mirror-frame__video"
            aria-label="Camera preview"
            autoPlay
            muted
            playsInline
          />
        )}
      </div>
    </div>
  );
}

export interface SeanceMirrorViewProps {
  displayName: string;
  state: MirrorState;
  preview: MediaStream | null;
  tonePlaying: boolean;
  toneSupported: boolean;
  subscribeLevel(listener: () => void): () => void;
  getLevel(): number;
  onSelect(kind: MediaKind, id: string): void;
  onToggle(kind: InputKind): void;
  onTestTone(): void;
  onJoin(): void;
}

/** The step label in the Seance_Mirror header (Req 62.4). */
export const MIRROR_STEP = '2 of 2';

/** The Seance_Mirror screen for a given state; all behavior lives in the callbacks. */
export function SeanceMirrorView(props: SeanceMirrorViewProps) {
  const { state } = props;
  const messages = mirrorMessages(state);
  return (
    <div className="arrival-screen" data-screen="mirror">
      <HauntedPanel title="The Seance Mirror" titleId="mirror-title" wide step={MIRROR_STEP}>
        {/* The body scrolls; the footer with Join always stays in view (Req 62.4). */}
        <div className="arrival-card">
          <div className="mirror arrival-card__body">
            <MirrorPreview stream={props.preview} />
            <div className="mirror__controls">
              <p className="haunted-panel__body mirror__intro">
                Check your camera, microphone, and speakers, {props.displayName}.
              </p>

              <div className="mirror-device">
                <DeviceSelect kind="camera" state={state} onSelect={props.onSelect} />
                <DeviceToggle kind="camera" state={state} onToggle={props.onToggle} />
              </div>

              <div className="mirror-device">
                <DeviceSelect kind="microphone" state={state} onSelect={props.onSelect} />
                <DeviceToggle kind="microphone" state={state} onToggle={props.onToggle} />
                <MicMeter
                  subscribe={props.subscribeLevel}
                  getLevel={props.getLevel}
                  active={isOn(state, 'microphone')}
                />
              </div>

              <div className="mirror-device">
                <DeviceSelect kind="speaker" state={state} onSelect={props.onSelect} />
                <button
                  type="button"
                  className="haunted-button"
                  disabled={!props.toneSupported || props.tonePlaying}
                  onClick={props.onTestTone}
                >
                  {props.tonePlaying ? 'Playing…' : 'Test speaker'}
                </button>
              </div>

              <ul className="mirror__messages" role="status" aria-live="polite">
                {messages.map((m) => (
                  <li
                    key={`${m.kind}-${m.text}`}
                    className={m.tone === 'error' ? 'haunted-form__error' : 'mirror__info'}
                    data-kind={m.kind}
                  >
                    {m.text}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="arrival-card__footer">
            {/* Join is always enabled, whatever the devices say (Req 4.7, 4.9). */}
            <WaxSealButton onClick={props.onJoin}>Join</WaxSealButton>
          </div>
        </div>
      </HauntedPanel>
    </div>
  );
}

/**
 * The Seance_Mirror device check (Req 4): lists and preselects devices, previews the camera
 * in a mirror frame, meters the microphone, plays a speaker test tone, and joins the World
 * with the devices and on/off states shown. Leaving the screen stops every track.
 */
export function SeanceMirror({
  displayName,
  onJoin,
  createMedia = () => createBrowserMirrorMedia(createWebAudio()),
}: {
  displayName: string;
  onJoin(selection: MediaSelection): void;
  createMedia?: () => MirrorMedia<MediaStream>;
}) {
  const [media] = useState(createMedia);
  useEffect(() => {
    void media.start();
    return () => media.stop();
  }, [media]);
  const snapshot = useSyncExternalStore(media.subscribe, media.getSnapshot, media.getSnapshot);
  return (
    <SeanceMirrorView
      displayName={displayName}
      state={snapshot.state}
      preview={snapshot.preview}
      tonePlaying={snapshot.tonePlaying}
      toneSupported={typeof AudioContext === 'function'}
      subscribeLevel={media.subscribeLevel}
      getLevel={media.getLevel}
      onSelect={(kind, id) => media.select(kind, id)}
      onToggle={(kind) => media.toggle(kind)}
      onTestTone={() => void media.playTestTone()}
      onJoin={() => {
        const selection = media.joinSelection();
        media.stop();
        onJoin(selection);
      }}
    />
  );
}
