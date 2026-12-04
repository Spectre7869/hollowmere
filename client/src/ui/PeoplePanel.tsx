import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import type { AvatarAssets } from '../avatar/avatar-assets';
import type { ClientEvents, EventBus } from '../bus';
import { SenderIcon } from '../chat/ChatPanel';
import type { PeopleDirectorySnapshot } from '../net/people-directory';
import { useImageUrl } from './assets-context';
import { KnockButton } from './DoorKnock';
import { HauntedPanel } from './HauntedPanel';
import { useDismiss } from './use-dismiss';
import { peopleRows, type PersonRow } from './people-panel-state';
import { StatusIcon } from './StatusSelector';

export const NO_PEOPLE_TEXT = 'Nobody else is here yet.';

export interface PeoplePanelViewProps {
  rows: readonly PersonRow[];
  avatar: AvatarAssets | null;
  /** The User being located or followed, or null. */
  locatingId: string | null;
  followingId: string | null;
  onLocate(userId: string): void;
  onStopLocate(): void;
  onFollow(userId: string): void;
  onStopFollow(): void;
  onMessage(userId: string): void;
  /** Wave at a User from anywhere (Req 44.7). */
  onWave(userId: string): void;
  /** Ring a User to invite them over (Req 22.2, 46.1). */
  onRing(userId: string): void;
  /** Knock on the Private_Area a listed User is inside (Req 45.7). */
  onKnock(areaId: string): void;
  onClose(): void;
}

type RowActions = Pick<
  PeoplePanelViewProps,
  | 'onLocate'
  | 'onStopLocate'
  | 'onFollow'
  | 'onStopFollow'
  | 'onMessage'
  | 'onWave'
  | 'onRing'
  | 'onKnock'
>;

function PersonRowView({
  row,
  avatar,
  locating,
  following,
  onLocate,
  onStopLocate,
  onFollow,
  onStopFollow,
  onMessage,
  onWave,
  onRing,
  onKnock,
}: RowActions & {
  row: PersonRow;
  avatar: AvatarAssets | null;
  locating: boolean;
  following: boolean;
}) {
  const { userId, name } = row;
  return (
    <li
      className="people-row"
      data-user-id={userId}
      data-local={row.isLocal ? 'true' : 'false'}
      data-status={row.status}
    >
      <SenderIcon config={row.avatarConfig} name={name} avatar={avatar} />
      <div className="people-row__info">
        <span className="people-row__name">
          {name}
          {row.isLocal && <span className="people-row__you"> (you)</span>}
        </span>
        <span className="people-row__status">
          <StatusIcon icon={row.statusIcon} />
          <span className="people-row__status-label">{row.statusLabel}</span>
        </span>
        <span className="people-row__area">{row.areaLabel}</span>
      </div>
      {!row.isLocal && (
        <div className="people-row__actions" role="group" aria-label={`Actions for ${name}`}>
          <button
            type="button"
            className="haunted-button people-row__action"
            data-action={locating ? 'stop-locate' : 'locate'}
            aria-label={locating ? `Stop locating ${name}` : `Locate ${name}`}
            onClick={() => (locating ? onStopLocate() : onLocate(userId))}
          >
            {locating ? 'Stop locating' : 'Locate'}
          </button>
          <button
            type="button"
            className="haunted-button people-row__action"
            data-action={following ? 'stop-follow' : 'follow'}
            aria-label={following ? `Stop following ${name}` : `Follow ${name}`}
            onClick={() => (following ? onStopFollow() : onFollow(userId))}
          >
            {following ? 'Stop following' : 'Follow'}
          </button>
          <button
            type="button"
            className="haunted-button people-row__action"
            data-action="message"
            aria-label={`Message ${name}`}
            onClick={() => onMessage(userId)}
          >
            Message
          </button>
          <button
            type="button"
            className="haunted-button people-row__action"
            data-action="wave"
            aria-label={`Wave at ${name}`}
            onClick={() => onWave(userId)}
          >
            Wave
          </button>
          <button
            type="button"
            className="haunted-button people-row__action"
            data-action="ring"
            aria-label={`Ring ${name}`}
            onClick={() => onRing(userId)}
          >
            Ring
          </button>
          {row.knockAreaId !== null && (
            <KnockButton
              areaId={row.knockAreaId}
              className="haunted-button people-row__action"
              onKnock={onKnock}
            />
          )}
        </div>
      )}
    </li>
  );
}

/**
 * The People_Panel (Req 21.4, 22.1, 22.2): every connected User with name, Avatar icon,
 * Status icon and haunted label, and Area; Locate, Follow, Message, Wave, and Ring on everyone
 * but the local User, and Knock on Users inside a Private_Area the local Avatar is not in
 * (Req 45.7). Escape closes it.
 */
export function PeoplePanelView(props: PeoplePanelViewProps) {
  const { rows, avatar, locatingId, followingId, onClose } = props;
  const titleId = `${useId()}-title`;
  const closeRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  // A finger tap outside closes it; a mouse click on the World to walk does not (Req 60.4).
  useDismiss(rootRef, onClose, { touchOnly: true });
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    // Handled here, so the World's Escape (cancel Locate) does not also fire.
    e.preventDefault();
    e.stopPropagation();
    onClose();
  };
  return (
    <div ref={rootRef} className="people-panel" onKeyDown={onKeyDown}>
      <HauntedPanel title="People" titleId={titleId} onClose={onClose} closeRef={closeRef}>
        {rows.length <= 1 && <p className="people-panel__info">{NO_PEOPLE_TEXT}</p>}
        <ul className="people-list" aria-label="People in the Space">
          {rows.map((row) => (
            <PersonRowView
              key={row.userId}
              row={row}
              avatar={avatar}
              locating={locatingId === row.userId}
              following={followingId === row.userId}
              onLocate={props.onLocate}
              onStopLocate={props.onStopLocate}
              onFollow={props.onFollow}
              onStopFollow={props.onStopFollow}
              onMessage={props.onMessage}
              onWave={props.onWave}
              onRing={props.onRing}
              onKnock={props.onKnock}
            />
          ))}
        </ul>
      </HauntedPanel>
    </div>
  );
}

/** Gives keyboard focus back to the World, so keys move the Avatar again. */
function returnFocusToWorld(): void {
  if (typeof document === 'undefined') return;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}

/** The parts of the directory and chat the panel uses. */
export interface PeopleSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): PeopleDirectorySnapshot;
}

/** The People_Panel wired to the directory, the bus, and the ChatCenter. */
export function PeoplePanel({
  open,
  onClose,
  directory,
  bus,
  openDirect,
  avatar,
}: {
  open: boolean;
  onClose(): void;
  directory: PeopleSource;
  bus: EventBus<ClientEvents>;
  openDirect(userId: string): void;
  avatar: AvatarAssets | null;
}) {
  const snapshot = useSyncExternalStore(
    directory.subscribe,
    directory.getSnapshot,
    directory.getSnapshot,
  );
  const [locatingId, setLocatingId] = useState<string | null>(null);
  const [followingId, setFollowingId] = useState<string | null>(null);
  useEffect(() => {
    const offs = [
      bus.on('locate:state', ({ userId }) => setLocatingId(userId)),
      bus.on('follow:state', ({ userId }) => setFollowingId(userId)),
    ];
    return () => offs.forEach((off) => off());
  }, [bus]);
  const rows = useMemo(
    () => peopleRows(snapshot.local, snapshot.remotes, snapshot.areas),
    [snapshot],
  );
  if (!open) return null;
  return (
    <PeoplePanelView
      rows={rows}
      avatar={avatar}
      locatingId={locatingId}
      followingId={followingId}
      onLocate={(userId) => bus.emit('locate:start', { userId })}
      onStopLocate={() => bus.emit('locate:stop', {})}
      onFollow={(userId) => bus.emit('follow:start', { userId })}
      onStopFollow={() => bus.emit('follow:stop', {})}
      onMessage={openDirect}
      onWave={(targetId) => bus.emit('wave:send', { targetId })}
      onRing={(targetId) => bus.emit('ring:send', { targetId })}
      onKnock={(areaId) => bus.emit('knock:send', { areaId })}
      onClose={() => {
        onClose();
        returnFocusToWorld();
      }}
    />
  );
}

/** The People button in the World chrome. */
export function PeopleButton({ open, onToggle }: { open: boolean; onToggle(): void }) {
  const icon = useImageUrl('icons/people.png');
  return (
    <button
      type="button"
      className="haunted-button media-controls__toggle people-button"
      data-menu-item="people"
      aria-expanded={open}
      aria-label="People"
      title="People"
      onClick={() => {
        onToggle();
        if (open) returnFocusToWorld();
      }}
    >
      <span
        aria-hidden="true"
        className="device-toggle__icon"
        style={icon === undefined ? undefined : { backgroundImage: icon }}
      />
    </button>
  );
}
