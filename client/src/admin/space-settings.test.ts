import { describe, expect, it, vi } from 'vitest';
import {
  ok,
  err,
  SPACE_NAME_RULE_MESSAGE,
  type AdminResult,
  type Result,
} from '@hollowmere/shared';
import type { AdminTimers } from './admin-actions';
import {
  absoluteInviteUrl,
  canShowSpaceSettings,
  COPY_FEEDBACK_DEADLINE_MS,
  COPIED_RESET_MS,
  ROTATE_DONE_TEXT,
  SPACE_RENAMED_TEXT,
  SpaceSettingsController,
  type ClipboardLike,
} from './space-settings';

/** Timers the test fires by hand, by delay. */
function manualTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const timers: AdminTimers = {
    setTimeout: (fn, ms) => {
      pending.set(next, { fn, ms });
      return next++;
    },
    clearTimeout: (handle) => {
      pending.delete(handle as number);
    },
  };
  const fire = (ms: number) => {
    for (const [id, t] of [...pending]) {
      if (t.ms !== ms) continue;
      pending.delete(id);
      t.fn();
    }
  };
  return { timers, fire, pending };
}

const LINK = 'https://hm.example/s/old-code';

function setup(clipboard: ClipboardLike | null = { writeText: async () => {} }) {
  const clock = manualTimers();
  const senders = {
    rename: vi.fn(async (): Promise<Result<AdminResult>> =>
      ok({ action: 'admin:rename', ok: true }),
    ),
    rotateInvite: vi.fn(async (): Promise<Result<AdminResult>> =>
      ok({ action: 'admin:rotate-invite', ok: true, inviteLink: '/s/new-code' }),
    ),
  };
  const controller = new SpaceSettingsController({
    spaceId: 'space-1',
    fetchSettings: async () => ok({ name: 'Hollowmere Office', inviteLink: LINK }),
    senders,
    clipboard,
    origin: 'https://app.example',
    timers: clock.timers,
  });
  return { controller, senders, clock };
}

describe('Space settings visibility (Req 40.10)', () => {
  it('shows the block only to Roles holding space.settings', () => {
    expect(canShowSpaceSettings('OWNER')).toBe(true);
    expect(canShowSpaceSettings('ADMIN')).toBe(true);
    expect(canShowSpaceSettings('MEMBER')).toBe(false);
    expect(canShowSpaceSettings('GUEST')).toBe(false);
    expect(canShowSpaceSettings(null)).toBe(false);
  });
});

describe('SpaceSettingsController load and rename (Req 40.1, 40.2)', () => {
  it('loads the name into the field and the link as an absolute URL', async () => {
    const { controller } = setup();
    await controller.start();
    expect(controller.getSnapshot()).toMatchObject({
      load: 'ready',
      draft: 'Hollowmere Office',
      inviteLink: LINK,
    });
    expect(absoluteInviteUrl('/s/abc', 'https://app.example')).toBe('https://app.example/s/abc');
  });

  it('shows the 1-to-64 rule message and sends nothing for a blank or long name', async () => {
    const { controller, senders } = setup();
    await controller.start();
    for (const bad of ['   ', 'x'.repeat(65)]) {
      controller.setDraft(bad);
      await controller.rename();
      expect(controller.getSnapshot().nameError).toBe(SPACE_NAME_RULE_MESSAGE);
    }
    expect(senders.rename).not.toHaveBeenCalled();
    controller.setDraft('  Haunted HQ ');
    expect(controller.getSnapshot().nameError).toBeNull();
    await controller.rename();
    expect(senders.rename).toHaveBeenCalledWith('Haunted HQ');
    expect(controller.getSnapshot()).toMatchObject({
      draft: 'Haunted HQ',
      renameNotice: { tone: 'info', text: SPACE_RENAMED_TEXT },
    });
  });

  it("shows the server's message when the rename is denied", async () => {
    const { controller, senders } = setup();
    senders.rename.mockResolvedValueOnce(err('permission', 'Not allowed.'));
    await controller.start();
    await controller.rename();
    expect(controller.getSnapshot().renameNotice).toEqual({ tone: 'error', text: 'Not allowed.' });
  });
});

describe('SpaceSettingsController copy (Req 40.7, 40.8)', () => {
  it('writes the absolute link and shows Copied, then resets', async () => {
    const writeText = vi.fn(async () => {});
    const { controller, clock } = setup({ writeText });
    await controller.start();
    await controller.copy();
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(controller.getSnapshot().copy).toBe('copied');
    clock.fire(COPIED_RESET_MS);
    expect(controller.getSnapshot().copy).toBe('idle');
  });

  it('falls back to select-and-ask when the clipboard rejects or is missing', async () => {
    const rejecting = setup({ writeText: async () => Promise.reject(new Error('denied')) });
    await rejecting.controller.start();
    await rejecting.controller.copy();
    expect(rejecting.controller.getSnapshot().copy).toBe('blocked');

    const missing = setup(null);
    await missing.controller.start();
    await missing.controller.copy();
    expect(missing.controller.getSnapshot().copy).toBe('blocked');
  });

  it('falls back when the write has not settled within 500 ms', async () => {
    const { controller, clock } = setup({ writeText: () => new Promise<void>(() => {}) });
    await controller.start();
    const copying = controller.copy();
    expect(controller.getSnapshot().copy).toBe('idle');
    clock.fire(COPY_FEEDBACK_DEADLINE_MS);
    await copying;
    expect(controller.getSnapshot().copy).toBe('blocked');
  });
});

describe('SpaceSettingsController rotation (Req 40.3, 40.7)', () => {
  it('sends nothing until the confirm step, and Cancel sends nothing', async () => {
    const { controller, senders } = setup();
    await controller.start();
    await controller.confirmRotate();
    expect(senders.rotateInvite).not.toHaveBeenCalled();
    controller.askRotate();
    expect(controller.getSnapshot().confirmingRotate).toBe(true);
    expect(senders.rotateInvite).not.toHaveBeenCalled();
    controller.cancelRotate();
    await controller.confirmRotate();
    expect(senders.rotateInvite).not.toHaveBeenCalled();
  });

  it('replaces the shown link with the admin:result link after confirming', async () => {
    const { controller, senders } = setup();
    await controller.start();
    await controller.copy();
    controller.askRotate();
    await controller.confirmRotate();
    expect(senders.rotateInvite).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({
      inviteLink: 'https://app.example/s/new-code',
      copy: 'idle',
      confirmingRotate: false,
      rotateNotice: { tone: 'info', text: ROTATE_DONE_TEXT },
    });
  });

  it('keeps the old link and shows the message when rotation is denied', async () => {
    const { controller, senders } = setup();
    senders.rotateInvite.mockResolvedValueOnce(err('permission', 'Not allowed.'));
    await controller.start();
    controller.askRotate();
    await controller.confirmRotate();
    expect(controller.getSnapshot()).toMatchObject({
      inviteLink: LINK,
      rotateNotice: { tone: 'error', text: 'Not allowed.' },
    });
  });
});
