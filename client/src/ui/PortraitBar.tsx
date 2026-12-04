import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { ClientMode } from '@hollowmere/shared';
import type { AvatarAssets } from '../avatar/avatar-assets';
import { AvatarThumb } from '../avatar/AvatarCanvas';
import { lookFromPresence } from '../game/avatar-sprites';
import type { RemoteVideo } from '../media/media-adapter';
import type { MediaSnapshot } from '../media/media-controller';
import {
  INITIAL_VIDEO_LIVENESS,
  VIDEO_POLL_MS,
  enlargedAfter,
  portraitFrames,
  showsVideo,
  toggleEnlarged,
  videoFrameSeen,
  videoProgressSeen,
  type CameraFrame,
  type PortraitFrame,
  type ScreenFrame,
  type VideoLiveness,
} from '../media/portrait-frames';
import { getMode } from '../mode';
import type { RemotePeopleSnapshot } from '../net/remote-people';
import { useImageUrl } from './assets-context';

/** Shown when a connected User's Presence has not arrived yet. */
export const UNKNOWN_NAME = 'Visitor';
export const CONNECTION_FAILED_TEXT = 'Connection failed';

/** Avatar portrait scale (nearest-neighbor) at normal and enlarged size. */
const PORTRAIT_SCALE = { normal: 3, enlarged: 6 } as const;

const ALL_LAYERS = ['body', 'outfit', 'head', 'accessory', 'aura'] as const;

const clock = (): number => performance.now();

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?(callback: () => void): number;
  cancelVideoFrameCallback?(handle: number): void;
};

/** Decoded frame count where the browser reports it, else playback time. */
function progressMarker(el: HTMLVideoElement): number | null {
  if (typeof el.getVideoPlaybackQuality === 'function') {
    return el.getVideoPlaybackQuality().totalVideoFrames;
  }
  return Number.isFinite(el.currentTime) ? el.currentTime : null;
}

/**
 * Attaches `video` to a `<video>` element and reports whether frames are arriving: true
 * from the first frame, false after 3 s without one (Req 15.8). Frames are seen through
 * `requestVideoFrameCallback` where available and, always, by polling the decoded frame
 * count (or playback time) every `VIDEO_POLL_MS`.
 */
function useVideoLive(video: RemoteVideo, ref: { current: HTMLVideoElement | null }): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = ref.current as FrameCallbackVideo | null;
    if (el === null) return;
    video.attach(el);
    let state: VideoLiveness = INITIAL_VIDEO_LIVENESS;
    let handle: number | null = null;
    const update = () => setLive(showsVideo(state, clock()));
    const onFrame = () => {
      state = videoFrameSeen(state, clock());
      update();
      handle = el.requestVideoFrameCallback?.(onFrame) ?? null;
    };
    handle = el.requestVideoFrameCallback?.(onFrame) ?? null;
    const poll = setInterval(() => {
      state = videoProgressSeen(state, progressMarker(el), clock());
      update();
    }, VIDEO_POLL_MS);
    return () => {
      clearInterval(poll);
      if (handle !== null) el.cancelVideoFrameCallback?.(handle);
      video.detach(el);
      setLive(false);
    };
  }, [video, ref]);
  return live;
}

/**
 * The camera video, with the Avatar portrait over it until frames arrive and whenever
 * they stop for 3 s. The video stays mounted under the portrait so frames that resume
 * are seen and the video shows again within `VIDEO_POLL_MS` (Req 15.8).
 */
function PortraitVideo({
  video,
  portrait,
  screen = false,
}: {
  video: RemoteVideo;
  portrait: ReactNode;
  /** A Screen_Share: scaled to fit with its aspect ratio kept (Req 53.4). */
  screen?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const live = useVideoLive(video, ref);
  return (
    <>
      <video
        ref={ref}
        className={`portrait-frame__video${screen ? ' portrait-frame__video--screen' : ''}`}
        data-live={live}
        autoPlay
        muted
        playsInline
        aria-hidden="true"
      />
      {!live && portrait}
    </>
  );
}

/** The User's current look, drawn from its Avatar_Config (Req 15.2). */
function AvatarPortrait({
  avatarConfig,
  name,
  avatar,
  scale,
}: {
  avatarConfig: string | null;
  name: string;
  avatar: AvatarAssets | null;
  scale: number;
}) {
  const config = useMemo(
    () =>
      avatar === null || avatarConfig === null
        ? null
        : lookFromPresence(avatarConfig, avatar.catalog),
    [avatar, avatarConfig],
  );
  return (
    <span className="portrait-frame__portrait" data-portrait="avatar">
      {avatar !== null && config !== null ? (
        <AvatarThumb config={config} layers={ALL_LAYERS} assets={avatar} scale={scale} />
      ) : (
        <span className="portrait-frame__initial" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function MutedIndicator() {
  const icon = useImageUrl('icons/mic-off.png');
  return (
    <span
      className="portrait-frame__muted"
      data-indicator="muted"
      style={icon === undefined ? undefined : { backgroundImage: icon }}
    />
  );
}

export interface PortraitFrameViewProps {
  frame: CameraFrame;
  name: string;
  avatarConfig: string | null;
  avatar: AvatarAssets | null;
  enlarged: boolean;
  /** The Active_Speaker glow (task 12.11) styles frames with this flag. */
  speaking: boolean;
  /** Called with the frame key. */
  onToggle(key: string): void;
}

/** Brings an enlarged frame into view in the horizontally scrolling row. */
function useScrollIntoViewWhen(enlarged: boolean): { current: HTMLButtonElement | null } {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (enlarged) ref.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [enlarged]);
  return ref;
}

/**
 * One gilded frame: video or Avatar portrait, the muted and connection-failed indicators,
 * and a name label that ellipsizes, with the full name in a tooltip on hover and keyboard
 * focus (Req 15.6). Activating the frame enlarges or restores it (Req 15.3, 15.4).
 */
export function PortraitFrameView({
  frame,
  name,
  avatarConfig,
  avatar,
  enlarged,
  speaking,
  onToggle,
}: PortraitFrameViewProps) {
  const tooltipId = useId();
  const scale = enlarged ? PORTRAIT_SCALE.enlarged : PORTRAIT_SCALE.normal;
  const portrait = (
    <AvatarPortrait avatarConfig={avatarConfig} name={name} avatar={avatar} scale={scale} />
  );
  const states = [
    frame.microphoneMuted ? 'microphone muted' : null,
    frame.failed ? 'connection failed' : null,
  ].filter((s) => s !== null);
  const label = [name, ...states].join(', ');
  const ref = useScrollIntoViewWhen(enlarged);
  return (
    <li className="portrait-bar__item">
      <button
        ref={ref}
        type="button"
        className={`portrait-frame${enlarged ? ' portrait-frame--enlarged' : ''}${speaking ? ' portrait-frame--speaking' : ''}`}
        data-user-id={frame.userId}
        data-frame-key={frame.key}
        data-speaking={speaking}
        aria-pressed={enlarged}
        aria-label={`${label}. ${enlarged ? 'Restore size' : 'Enlarge'}.`}
        aria-describedby={tooltipId}
        onClick={() => onToggle(frame.key)}
      >
        <span className="portrait-frame__picture">
          {frame.video === null ? (
            portrait
          ) : (
            <PortraitVideo video={frame.video} portrait={portrait} />
          )}
          {frame.microphoneMuted && <MutedIndicator />}
          {frame.failed && (
            <span className="portrait-frame__failed" data-indicator="failed">
              {CONNECTION_FAILED_TEXT}
            </span>
          )}
          <span id={tooltipId} className="portrait-frame__tooltip" role="tooltip">
            {name}
          </span>
        </span>
        <span className="portrait-frame__name" aria-hidden="true">
          {name}
        </span>
      </button>
    </li>
  );
}

/** A Screen_Share frame's label (Req 53.1). */
export const screenLabel = (name: string): string => `${name}'s screen`;
/** Shown in a Screen_Share frame while its video is not arriving (Req 53.3). */
export const screenWaitingText = (name: string): string => `Waiting for ${name}'s screen`;

export interface ScreenFrameViewProps {
  frame: ScreenFrame;
  /** The sharer's display name. */
  name: string;
  enlarged: boolean;
  /** Called with the frame key. */
  onToggle(key: string): void;
}

/**
 * One Screen_Share frame in the plain gilded frame, never with the Active_Speaker glow or
 * candle flame (Req 53.5). The video is scaled to fit with its aspect ratio kept; the
 * "Waiting for {Name}'s screen" text shows until frames arrive and after 3 s without one,
 * keeping the label (Req 53.3). Enlarged, it fills at least 80% of the viewport in each
 * dimension (Req 53.4). The label ellipsizes, with the full label in a tooltip on hover
 * and keyboard focus (Req 53.1).
 */
export function ScreenFrameView({ frame, name, enlarged, onToggle }: ScreenFrameViewProps) {
  const tooltipId = useId();
  const ref = useScrollIntoViewWhen(enlarged);
  const label = screenLabel(name);
  const waiting = (
    <span className="portrait-frame__waiting" data-placeholder="screen">
      {screenWaitingText(name)}
    </span>
  );
  return (
    <li className="portrait-bar__item">
      <button
        ref={ref}
        type="button"
        className={`portrait-frame portrait-frame--screen${enlarged ? ' portrait-frame--enlarged' : ''}`}
        data-screen-of={frame.userId}
        data-frame-key={frame.key}
        aria-pressed={enlarged}
        aria-label={`${label}. ${enlarged ? 'Restore size' : 'Enlarge'}.`}
        aria-describedby={tooltipId}
        onClick={() => onToggle(frame.key)}
      >
        <span className="portrait-frame__picture">
          <PortraitVideo video={frame.video} portrait={waiting} screen />
          <span id={tooltipId} className="portrait-frame__tooltip" role="tooltip">
            {label}
          </span>
        </span>
        <span className="portrait-frame__name" aria-hidden="true">
          {label}
        </span>
      </button>
    </li>
  );
}

export interface PortraitBarViewProps {
  frames: readonly PortraitFrame[];
  people: RemotePeopleSnapshot;
  avatar: AvatarAssets | null;
  /** The enlarged frame's key; ignored when no frame has that key. */
  enlarged: string | null;
  /** Users who are the Active_Speaker (task 12.11); glows camera frames only. */
  speaking?: ReadonlySet<string>;
  /** Called with the activated frame's key. */
  onToggle(key: string): void;
}

/**
 * The row of frames at the top edge, scrolling horizontally when it overflows (Req 15.9).
 * Renders nothing without frames, so the bar hides with the last call (Req 15.7).
 */
export function PortraitBarView({
  frames,
  people,
  avatar,
  enlarged,
  speaking,
  onToggle,
}: PortraitBarViewProps) {
  if (frames.length === 0) return null;
  const shown = enlargedAfter(enlarged, frames);
  return (
    <section className="portrait-bar" aria-label="People in your call">
      <ul className="portrait-bar__frames" tabIndex={0} aria-label="Call portraits">
        {frames.map((frame) => {
          const person = people.get(frame.userId);
          const name = person?.name || UNKNOWN_NAME;
          if (frame.kind === 'screen') {
            return (
              <ScreenFrameView
                key={frame.key}
                frame={frame}
                name={name}
                enlarged={shown === frame.key}
                onToggle={onToggle}
              />
            );
          }
          return (
            <PortraitFrameView
              key={frame.key}
              frame={frame}
              name={name}
              avatarConfig={person?.avatarConfig ?? null}
              avatar={avatar}
              enlarged={shown === frame.key}
              speaking={speaking?.has(frame.userId) ?? false}
              onToggle={onToggle}
            />
          );
        })}
      </ul>
    </section>
  );
}

/** The external stores the Portrait_Bar reads. */
export interface PortraitBarSources {
  media: { subscribe(listener: () => void): () => void; getSnapshot(): MediaSnapshot };
  people: { subscribe(listener: () => void): () => void; getSnapshot(): RemotePeopleSnapshot };
}

/**
 * The Portrait_Bar over the World (Req 15, 16.4, 17.3, 26.3, 53). Camera and Screen_Share
 * frames follow the media snapshot, which the media controller republishes within one
 * 50 ms tick of a call or share opening or closing; the Active_Speaker glow follows the
 * snapshot's `speaking` set unless a `speaking` prop overrides it. One frame of either
 * kind is enlarged at a time; clicking it again or pressing Escape restores it, and it
 * closes when its frame is removed. Basic mode shows no Screen_Share frames (Req 33.1).
 */
export function PortraitBar({
  media,
  people,
  avatar,
  speaking,
  mode = getMode(),
}: PortraitBarSources & {
  avatar: AvatarAssets | null;
  speaking?: ReadonlySet<string>;
  /** The client mode; defaults to the one chosen at load. */
  mode?: ClientMode;
}) {
  const snapshot = useSyncExternalStore(media.subscribe, media.getSnapshot, media.getSnapshot);
  const known = useSyncExternalStore(people.subscribe, people.getSnapshot, people.getSnapshot);
  const screens = mode === 'basic' ? undefined : snapshot.screens;
  const frames = useMemo(() => portraitFrames(snapshot.peers, screens), [snapshot.peers, screens]);
  const [enlarged, setEnlarged] = useState<string | null>(null);
  const shown = enlargedAfter(enlarged, frames);

  // A removed frame's enlarged view closes for good, not just while it is gone.
  useEffect(() => {
    if (shown !== enlarged) setEnlarged(shown);
  }, [shown, enlarged]);

  useEffect(() => {
    if (shown === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setEnlarged(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);

  return (
    <PortraitBarView
      frames={frames}
      people={known}
      avatar={avatar}
      enlarged={shown}
      speaking={speaking ?? snapshot.speaking}
      onToggle={(key) => setEnlarged((current) => toggleEnlarged(current, key))}
    />
  );
}
