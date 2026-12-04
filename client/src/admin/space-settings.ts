/**
 * State for the Space settings block of the Members panel (Req 40.1, 40.2, 40.3, 40.7, 40.8)
 * as a React external store. It loads the name and the current Invite_Link from
 * `GET /settings`, validates a rename with the shared Space name rule before sending
 * `admin:rename`, copies the absolute link through an injectable clipboard, and sends
 * `admin:rotate-invite` only after the confirm step. The fresh link comes back in
 * `admin:result` and replaces the shown link. The server checks the Role on every request.
 */
import {
  hasPermission,
  validateSpaceName,
  type AdminResult,
  type Result,
  type SpaceRole,
} from '@hollowmere/shared';
import type { AdminTimers } from './admin-actions';
import type { FetchSettings } from './members-api';

/** The block is shown only to Roles holding `space.settings` (Owner and Admin). */
export function canShowSpaceSettings(role: SpaceRole | null): boolean {
  return role !== null && hasPermission(role, 'space.settings');
}

/** A copy that has not settled by then counts as blocked, so feedback comes within 500 ms. */
export const COPY_FEEDBACK_DEADLINE_MS = 500;
/** How long "Copied" stays before the button reads "Copy" again. */
export const COPIED_RESET_MS = 2_000;

export const COPIED_TEXT = 'Copied';
export const COPY_BLOCKED_HINT =
  'Your browser blocked the clipboard. The link is selected: press Ctrl+C (or Cmd+C) to copy it.';
export const SPACE_RENAMED_TEXT = 'Space renamed.';
export const ROTATE_CONFIRM_TEXT =
  'Generate a fresh invite link? The old link stops working at once. People already in the World stay.';
export const ROTATE_DONE_TEXT = 'A fresh invite link is ready. The old link no longer works.';
export const ROTATE_NO_LINK_MESSAGE = 'The server did not send a new link. Try again.';

/** The clipboard the copy button writes to (`navigator.clipboard` in the browser). */
export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

/** The two senders the block needs (an `AdminActions`). */
export interface SettingsSenders {
  rename(name: string): Promise<Result<AdminResult>>;
  rotateInvite(): Promise<Result<AdminResult>>;
}

export type CopyState = 'idle' | 'copied' | 'blocked';

export interface Notice {
  tone: 'info' | 'error';
  text: string;
}

export interface SpaceSettingsSnapshot {
  load: 'loading' | 'ready' | 'error';
  loadMessage: string | null;
  /** The name field's text. */
  draft: string;
  /** The 1-to-64 rule message while the draft breaks it after a rename attempt. */
  nameError: string | null;
  renameBusy: boolean;
  renameNotice: Notice | null;
  /** The current Invite_Link as an absolute URL, or null before it loads. */
  inviteLink: string | null;
  copy: CopyState;
  confirmingRotate: boolean;
  rotateBusy: boolean;
  rotateNotice: Notice | null;
}

export const INITIAL_SETTINGS: SpaceSettingsSnapshot = {
  load: 'loading',
  loadMessage: null,
  draft: '',
  nameError: null,
  renameBusy: false,
  renameNotice: null,
  inviteLink: null,
  copy: 'idle',
  confirmingRotate: false,
  rotateBusy: false,
  rotateNotice: null,
};

/**
 * The link as an absolute URL. The server sends an absolute link, but falls back to a path
 * when it has no configured origin; the page's origin completes it then.
 */
export function absoluteInviteUrl(link: string, origin: string | null): string {
  try {
    return new URL(link).href;
  } catch {
    // Not absolute on its own.
  }
  if (origin === null) return link;
  try {
    return new URL(link, origin).href;
  } catch {
    return link;
  }
}

const DEFAULT_TIMERS: AdminTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface SpaceSettingsOptions {
  spaceId: string;
  fetchSettings: FetchSettings;
  senders: SettingsSenders;
  /** Null when the browser offers no clipboard; copying then falls back at once. */
  clipboard: ClipboardLike | null;
  /** The page origin used to complete a relative link. */
  origin: string | null;
  timers?: AdminTimers;
}

export class SpaceSettingsController {
  private state: SpaceSettingsSnapshot = INITIAL_SETTINGS;
  private readonly listeners = new Set<() => void>();
  private readonly timers: AdminTimers;
  private copyResetHandle: unknown = null;
  private copyAttempt = 0;
  private disposed = false;

  constructor(private readonly options: SpaceSettingsOptions) {
    this.timers = options.timers ?? DEFAULT_TIMERS;
  }

  getSnapshot = (): SpaceSettingsSnapshot => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Loads the name and the current link; also the retry action. */
  async load(): Promise<void> {
    this.update({ load: 'loading', loadMessage: null });
    const result = await this.options.fetchSettings(this.options.spaceId);
    if (this.disposed) return;
    if (!result.ok) {
      this.update({ load: 'error', loadMessage: result.error.message });
      return;
    }
    this.update({
      load: 'ready',
      draft: result.value.name,
      inviteLink: absoluteInviteUrl(result.value.inviteLink, this.options.origin),
    });
  }

  setDraft(draft: string): void {
    this.update({ draft, nameError: null, renameNotice: null });
  }

  /** Checks the 1-to-64 rule; sends `admin:rename` only for a valid name (Req 40.2). */
  async rename(): Promise<void> {
    if (this.state.renameBusy) return;
    const valid = validateSpaceName(this.state.draft);
    if (!valid.ok) {
      this.update({ nameError: valid.error.message, renameNotice: null });
      return;
    }
    this.update({ nameError: null, renameNotice: null, renameBusy: true });
    const result = await this.options.senders.rename(valid.value);
    if (this.disposed) return;
    this.update(
      result.ok
        ? { renameBusy: false, draft: valid.value, renameNotice: info(SPACE_RENAMED_TEXT) }
        : { renameBusy: false, renameNotice: error(result.error.message) },
    );
  }

  /**
   * Writes the absolute link to the clipboard. "Copied" shows as soon as the write settles,
   * and a write that fails, is missing, or takes longer than 500 ms shows the fallback: the
   * view selects the read-only link and asks for a manual copy (Req 40.7, 40.8).
   */
  async copy(): Promise<void> {
    const link = this.state.inviteLink;
    if (link === null) return;
    const attempt = ++this.copyAttempt;
    this.clearCopyReset();
    const { clipboard } = this.options;
    if (clipboard === null) {
      this.update({ copy: 'blocked' });
      return;
    }
    let deadline: unknown = null;
    const outcome = await new Promise<CopyState>((resolve) => {
      deadline = this.timers.setTimeout(() => resolve('blocked'), COPY_FEEDBACK_DEADLINE_MS);
      let write: Promise<void>;
      try {
        write = clipboard.writeText(link);
      } catch {
        resolve('blocked');
        return;
      }
      write.then(
        () => resolve('copied'),
        () => resolve('blocked'),
      );
    });
    this.timers.clearTimeout(deadline);
    if (this.disposed || attempt !== this.copyAttempt) return;
    this.update({ copy: outcome });
    if (outcome === 'copied') {
      this.copyResetHandle = this.timers.setTimeout(() => {
        this.copyResetHandle = null;
        if (!this.disposed && this.state.copy === 'copied') this.update({ copy: 'idle' });
      }, COPIED_RESET_MS);
    }
  }

  /** Opens the confirm step; nothing is sent yet. */
  askRotate(): void {
    this.update({ confirmingRotate: true, rotateNotice: null });
  }

  cancelRotate(): void {
    this.update({ confirmingRotate: false });
  }

  /** Sends `admin:rotate-invite`, but only from the confirm step (Req 40.7). */
  async confirmRotate(): Promise<void> {
    if (!this.state.confirmingRotate || this.state.rotateBusy) return;
    this.update({ confirmingRotate: false, rotateBusy: true, rotateNotice: null });
    const result = await this.options.senders.rotateInvite();
    if (this.disposed) return;
    if (!result.ok) {
      this.update({ rotateBusy: false, rotateNotice: error(result.error.message) });
      return;
    }
    const link = result.value.inviteLink;
    if (typeof link !== 'string' || link === '') {
      this.update({ rotateBusy: false, rotateNotice: error(ROTATE_NO_LINK_MESSAGE) });
      return;
    }
    this.copyAttempt++;
    this.clearCopyReset();
    this.update({
      rotateBusy: false,
      inviteLink: absoluteInviteUrl(link, this.options.origin),
      copy: 'idle',
      rotateNotice: info(ROTATE_DONE_TEXT),
    });
  }

  /** (Re)starts after `dispose`, as React does when it remounts an effect, and loads. */
  start(): Promise<void> {
    this.disposed = false;
    return this.load();
  }

  /** Stops timers and ignores answers that arrive after the panel closed. */
  dispose(): void {
    this.disposed = true;
    this.clearCopyReset();
  }

  private clearCopyReset(): void {
    if (this.copyResetHandle !== null) this.timers.clearTimeout(this.copyResetHandle);
    this.copyResetHandle = null;
  }

  private update(patch: Partial<SpaceSettingsSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}

function info(text: string): Notice {
  return { tone: 'info', text };
}

function error(text: string): Notice {
  return { tone: 'error', text };
}
