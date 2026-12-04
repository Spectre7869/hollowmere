import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { AdminResult, MemberListItem, Result, SpaceRole } from '@hollowmere/shared';
import { AdminActions, type AssignableRole } from '../admin/admin-actions';
import { MembersStore, type MembersSnapshot } from '../admin/members-store';
import { MEMBERS_LOAD_FAILED_MESSAGE } from '../admin/members-api';
import {
  confirmQuestion,
  displayNameOf,
  nextConfirm,
  ROLE_LABELS,
  splitMembers,
  type ConfirmKind,
  type PendingConfirm,
} from '../admin/members-view';
import { rowActions } from '../admin/role-menu';
import type { ClientEvents, EventBus } from '../bus';
import { useRole } from '../net/role-store';
import { useImageUrl } from './assets-context';
import { HauntedPanel } from './HauntedPanel';
import { useDismiss } from './use-dismiss';
import { canShowSpaceSettings } from '../admin/space-settings';
import { SpaceSettingsBlock } from './SpaceSettingsBlock';

export const MEMBERS_LOADING_TEXT = 'Loading members…';

export interface MembersPanelViewProps {
  snapshot: MembersSnapshot;
  localRole: SpaceRole | null;
  localUserId: string;
  /** The row waiting for its Kick or Ban confirmation, or null. */
  confirm: PendingConfirm | null;
  /** The member whose request is in flight; that row's controls are disabled. */
  busyUserId: string | null;
  /** The last request's failure text, or null. */
  actionMessage: string | null;
  /**
   * Slot for the Space settings block (name, invite link, rotation), shown above the member
   * list. Task 26.26 fills it; the panel renders nothing for it while it is empty.
   */
  settings?: ReactNode;
  onRetry(): void;
  onClose(): void;
  onChangeRole(userId: string, role: AssignableRole): void;
  /** Opens the confirm step; nothing is sent yet. */
  onAskConfirm(userId: string, kind: ConfirmKind): void;
  onCancelConfirm(): void;
  /** The confirm button was pressed: send the pending Kick or Ban. */
  onConfirm(): void;
  onUnban(userId: string): void;
}

function MemberRowView({
  member,
  props,
}: {
  member: MemberListItem;
  props: MembersPanelViewProps;
}) {
  const { localRole, localUserId, confirm, busyUserId } = props;
  const name = displayNameOf(member);
  const isLocal = member.userId === localUserId;
  const actions = rowActions(localRole, {
    role: member.role,
    banned: member.banned,
    isLocal,
    online: member.online,
  });
  const busy = busyUserId === member.userId;
  const asking = confirm !== null && confirm.userId === member.userId ? confirm : null;
  return (
    <li
      className="members-row"
      data-user-id={member.userId}
      data-role={member.role}
      data-online={member.online ? 'true' : 'false'}
      data-banned={member.banned ? 'true' : 'false'}
      data-local={isLocal ? 'true' : 'false'}
    >
      <div className="members-row__main">
        <span aria-hidden="true" className="members-row__dot" />
        <span className="members-row__name">
          {name}
          {isLocal && <span className="members-row__you"> (you)</span>}
        </span>
        <span className="members-row__online">{member.online ? 'Online' : 'Offline'}</span>
        {actions.roles.length > 0 ? (
          <select
            className="haunted-form__input members-row__role-select"
            aria-label={`Role of ${name}`}
            value={member.role}
            disabled={busy}
            onChange={(e) => props.onChangeRole(member.userId, e.target.value as AssignableRole)}
          >
            {actions.roles.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        ) : (
          <span className="members-row__role">{ROLE_LABELS[member.role]}</span>
        )}
      </div>
      {(actions.kick || actions.ban || actions.unban) && (
        <div className="members-row__actions" role="group" aria-label={`Actions for ${name}`}>
          {actions.kick && (
            <button
              type="button"
              className="haunted-button members-row__action"
              data-action="kick"
              aria-label={`Kick ${name}`}
              disabled={busy}
              onClick={() => props.onAskConfirm(member.userId, 'kick')}
            >
              Kick
            </button>
          )}
          {actions.ban && (
            <button
              type="button"
              className="haunted-button members-row__action"
              data-action="ban"
              aria-label={`Ban ${name}`}
              disabled={busy}
              onClick={() => props.onAskConfirm(member.userId, 'ban')}
            >
              Ban
            </button>
          )}
          {actions.unban && (
            <button
              type="button"
              className="haunted-button members-row__action"
              data-action="unban"
              aria-label={`Unban ${name}`}
              disabled={busy}
              onClick={() => props.onUnban(member.userId)}
            >
              Unban
            </button>
          )}
        </div>
      )}
      {asking !== null && (
        <div
          className="members-row__confirm"
          role="group"
          aria-label={`Confirm ${asking.kind} of ${name}`}
          data-confirm={asking.kind}
        >
          <p className="members-row__confirm-text">{confirmQuestion(asking.kind, name)}</p>
          <button
            type="button"
            className="haunted-button members-row__action"
            data-action={`confirm-${asking.kind}`}
            autoFocus
            disabled={busy}
            onClick={props.onConfirm}
          >
            {asking.kind === 'kick' ? `Kick ${name}` : `Ban ${name}`}
          </button>
          <button
            type="button"
            className="haunted-button members-row__action"
            data-action="cancel"
            onClick={props.onCancelConfirm}
          >
            Cancel
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * The Members panel (Req 36, 37.1, 38.1, 39.8): members first (Owner to Guest, then by
 * name), then the Banned section with Unban. Each row offers only the actions the local
 * Role may take on it, and the local row offers none. Kick and Ban ask for confirmation
 * first. Escape cancels a pending confirm, otherwise closes the panel.
 */
export function MembersPanelView(props: MembersPanelViewProps) {
  const { snapshot, settings, actionMessage, onClose } = props;
  const titleId = `${useId()}-title`;
  const closeRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  // A finger tap outside closes it; a mouse click on the World to walk does not (Req 60.4).
  useDismiss(rootRef, onClose, { touchOnly: true });
  const sections = useMemo(() => splitMembers(snapshot.members), [snapshot.members]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    // Handled here, so the World's Escape (cancel Locate) does not also fire.
    e.preventDefault();
    e.stopPropagation();
    if (props.confirm !== null) props.onCancelConfirm();
    else onClose();
  };
  const loading = snapshot.status === 'loading' && snapshot.members.length === 0;
  return (
    <div ref={rootRef} className="members-panel" onKeyDown={onKeyDown}>
      <HauntedPanel title="Members" titleId={titleId} onClose={onClose} closeRef={closeRef}>
        {settings !== undefined && settings !== null && (
          <div className="members-panel__settings" data-slot="settings">
            {settings}
          </div>
        )}
        {snapshot.status === 'error' && (
          <div className="members-panel__error" role="alert">
            <p className="members-panel__info">{snapshot.message ?? MEMBERS_LOAD_FAILED_MESSAGE}</p>
            <button
              type="button"
              className="haunted-button members-panel__retry"
              data-action="retry"
              onClick={props.onRetry}
            >
              Try again
            </button>
          </div>
        )}
        {actionMessage !== null && (
          <p className="members-panel__info members-panel__action-message" role="alert">
            {actionMessage}
          </p>
        )}
        {loading && <p className="members-panel__info">{MEMBERS_LOADING_TEXT}</p>}
        {sections.members.length > 0 && (
          <ul className="members-list" aria-label="Members of the Space">
            {sections.members.map((m) => (
              <MemberRowView key={m.userId} member={m} props={props} />
            ))}
          </ul>
        )}
        {sections.banned.length > 0 && (
          <section className="members-banned" aria-labelledby={`${titleId}-banned`}>
            <h2 id={`${titleId}-banned`} className="members-banned__title">
              Banned
            </h2>
            <ul className="members-list" aria-label="Banned members">
              {sections.banned.map((m) => (
                <MemberRowView key={m.userId} member={m} props={props} />
              ))}
            </ul>
          </section>
        )}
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

/** The Members panel wired to its store, the admin senders, and the local Role. */
export function MembersPanel({
  open,
  onClose,
  store,
  actions,
  localRole,
  localUserId,
  settings = null,
}: {
  open: boolean;
  onClose(): void;
  store: MembersStore;
  actions: AdminActions;
  localRole: SpaceRole | null;
  localUserId: string;
  /** The Space settings block, or null for Roles without `space.settings`. */
  settings?: ReactNode;
}) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Load on open, and stop reacting to `members:changed` once closed.
  useEffect(() => {
    if (!open) return;
    void store.open();
    return () => {
      store.close();
      setConfirm(null);
      setBusyUserId(null);
      setActionMessage(null);
    };
  }, [open, store]);

  if (!open) return null;

  /** Sends one request, shows a failure, and reloads the list after every answer (Req 36.5). */
  const run = async (userId: string, send: () => Promise<Result<AdminResult>>) => {
    setBusyUserId(userId);
    setActionMessage(null);
    const result = await send();
    if (!result.ok) setActionMessage(result.error.message);
    setBusyUserId(null);
    void store.refresh();
  };

  return (
    <MembersPanelView
      snapshot={snapshot}
      localRole={localRole}
      localUserId={localUserId}
      confirm={confirm}
      busyUserId={busyUserId}
      actionMessage={actionMessage}
      settings={settings}
      onRetry={() => void store.refresh()}
      onClose={() => {
        onClose();
        returnFocusToWorld();
      }}
      onChangeRole={(userId, role) => void run(userId, () => actions.changeRole(userId, role))}
      onAskConfirm={(userId, kind) => setConfirm(nextConfirm({ type: 'ask', userId, kind }))}
      onCancelConfirm={() => setConfirm(nextConfirm({ type: 'cancel' }))}
      onConfirm={() => {
        if (confirm === null) return;
        const { userId, kind } = confirm;
        setConfirm(nextConfirm({ type: 'done' }));
        void run(userId, () => (kind === 'kick' ? actions.kick(userId) : actions.ban(userId)));
      }}
      onUnban={(userId) => void run(userId, () => actions.unban(userId))}
    />
  );
}

/**
 * Owns the Members store and the admin senders for one World, and renders the panel.
 * It listens to `members:changed` and to the server's answers on the bus; closing the panel
 * touches no call (Req 36.9).
 */
export function MembersHost({
  spaceId,
  userId,
  bus,
  open,
  onClose,
}: {
  spaceId: string;
  userId: string;
  bus: EventBus<ClientEvents>;
  open: boolean;
  onClose(): void;
}) {
  const store = useMemo(() => new MembersStore({ spaceId }), [spaceId]);
  const actions = useMemo(() => new AdminActions(bus), [bus]);
  const role = useRole();
  useEffect(() => store.attach(bus), [store, bus]);
  useEffect(() => actions.attach(), [actions]);
  return (
    <MembersPanel
      open={open}
      onClose={onClose}
      store={store}
      actions={actions}
      localRole={role}
      localUserId={userId}
      settings={
        canShowSpaceSettings(role) ? (
          <SpaceSettingsBlock spaceId={spaceId} senders={actions} />
        ) : null
      }
    />
  );
}

/** The Members button in the World chrome (Req 36.1). */
export function MembersButton({ open, onToggle }: { open: boolean; onToggle(): void }) {
  const icon = useImageUrl('icons/members.png');
  return (
    <button
      type="button"
      className="haunted-button media-controls__toggle members-button"
      data-menu-item="members"
      aria-expanded={open}
      aria-label="Members"
      title="Members"
      onClick={() => {
        onToggle();
        if (open) returnFocusToWorld();
      }}
    >
      <span
        aria-hidden="true"
        className="device-toggle__icon members-button__icon"
        style={icon === undefined ? undefined : { backgroundImage: icon }}
      />
    </button>
  );
}
