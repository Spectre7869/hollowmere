import { describe, expect, it } from 'vitest';
import { SHARE_ERROR_MESSAGES } from '../media/screen-share';
import {
  NO_AUDIENCE_MESSAGE,
  runShareAction,
  shareControlView,
  type ShareControlInput,
} from './share-control-state';

const base: ShareControlInput = {
  canShare: true,
  mode: 'full',
  sharing: false,
  starting: false,
  supported: true,
  audience: 0,
};
const view = (patch: Partial<ShareControlInput>) => shareControlView({ ...base, ...patch });

describe('shareControlView', () => {
  it('is idle with a start action', () => {
    expect(view({})).toMatchObject({
      state: 'idle',
      text: 'Share screen',
      disabled: false,
      dot: false,
      action: 'start',
    });
  });

  it('is starting while the picker is open, and a click cancels', () => {
    expect(view({ starting: true })).toMatchObject({
      state: 'starting',
      dot: false,
      action: 'stop',
    });
  });

  it('shows the audience and the dot while sharing (Req 52.11)', () => {
    expect(view({ sharing: true, audience: 3 })).toMatchObject({
      state: 'sharing',
      text: 'Sharing, visible to 3',
      pressed: true,
      dot: true,
      action: 'stop',
    });
  });

  it('says no one can see the screen when the peer set is empty, as under DND (Req 52.7)', () => {
    expect(view({ sharing: true, audience: 0 })).toMatchObject({
      state: 'sharing',
      text: NO_AUDIENCE_MESSAGE,
      dot: true,
      action: 'stop',
    });
    expect(NO_AUDIENCE_MESSAGE).toBe('No one can see your screen right now.');
  });

  it('is disabled with a message without getDisplayMedia (Req 52.3)', () => {
    expect(view({ supported: false })).toMatchObject({
      state: 'unsupported',
      text: SHARE_ERROR_MESSAGES.unsupported,
      disabled: true,
      action: null,
    });
  });

  it('is hidden for a Role without screen.share and in basic mode (Req 52.1, 52.12)', () => {
    expect(view({ canShare: false })).toBeNull();
    expect(view({ canShare: false, sharing: true })).toBeNull();
    expect(view({ mode: 'basic' })).toBeNull();
    expect(view({ mode: 'basic', sharing: true, audience: 2 })).toBeNull();
  });
});

describe('runShareAction', () => {
  const recorder = () => {
    const calls: string[] = [];
    return {
      calls,
      startScreenShare: () => calls.push('start'),
      stopScreenShare: () => calls.push('stop'),
    };
  };

  it('starts from idle and stops on a second click while sharing', () => {
    const media = recorder();
    runShareAction(view({})!.action, media);
    runShareAction(view({ sharing: true, audience: 1 })!.action, media);
    runShareAction(view({ supported: false })!.action, media);
    expect(media.calls).toEqual(['start', 'stop']);
  });
});
