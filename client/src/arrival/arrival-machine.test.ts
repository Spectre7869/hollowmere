import { describe, expect, it } from 'vitest';
import {
  arrivalReducer,
  initialArrivalState,
  isErrorScreen,
  SUCCESS_PATH,
  type ArrivalEvent,
  type ArrivalState,
} from './arrival-machine';
import type { JoinedSession } from './join-api';
import type { MediaSelection } from './mirror-state';

const session: JoinedSession = {
  spaceId: 'space-1',
  spaceName: 'Hollowmere Office',
  role: 'guest',
  reused: false,
  user: { id: 'u1', displayName: null, avatarConfig: null },
};

const media: MediaSelection = {
  cameraId: 'cam-1',
  microphoneId: 'default',
  speakerId: null,
  cameraOn: true,
  microphoneOn: false,
};

const run = (events: ArrivalEvent[], from: ArrivalState = initialArrivalState) =>
  events.reduce(arrivalReducer, from);

/** Every screen visited while applying `events`, without repeats. */
const screensVisited = (events: ArrivalEvent[]) => {
  const seen = [initialArrivalState.screen];
  let state = initialArrivalState;
  for (const e of events) {
    state = arrivalReducer(state, e);
    if (seen[seen.length - 1] !== state.screen) seen.push(state.screen);
  }
  return seen;
};

describe('arrivalReducer', () => {
  it('starts on the loader', () => {
    expect(initialArrivalState.screen).toBe('loader');
  });

  it('goes loader → customizer → mirror → world and nothing else (Req 1.6)', () => {
    const events: ArrivalEvent[] = [
      { type: 'join-succeeded', attempt: 1, session },
      { type: 'assets-loaded', attempt: 1 },
      { type: 'customizer-done', displayName: 'Casper' },
      { type: 'mirror-done', media },
    ];
    expect(screensVisited(events)).toEqual(SUCCESS_PATH);
    expect(run(events).displayName).toBe('Casper');
    expect(run(events).media).toEqual(media);
  });

  it('keeps the loader until both the assets and the session are in (Req 1.1, 1.5)', () => {
    const assetsOnly = run([{ type: 'assets-loaded', attempt: 1 }]);
    expect(assetsOnly.screen).toBe('loader');
    const sessionOnly = run([{ type: 'join-succeeded', attempt: 1, session }]);
    expect(sessionOnly.screen).toBe('loader');
    const both = run([{ type: 'join-succeeded', attempt: 1, session }], assetsOnly);
    expect(both.screen).toBe('customizer');
  });

  it.each(['not-found', 'access-denied', 'join-failed'] as const)(
    'shows %s for a join rejection and never the customizer (Req 1.3, 1.4, 1.9)',
    (reason) => {
      const state = run([
        { type: 'join-rejected', attempt: 1, reason },
        { type: 'assets-loaded', attempt: 1 },
        { type: 'customizer-done', displayName: 'Casper' },
      ]);
      expect(state.screen).toBe(reason);
      expect(state.session).toBeNull();
    },
  );

  it('replaces the loader with load-failed on asset failure (Req 1.8)', () => {
    const state = run([
      { type: 'assets-failed', attempt: 1 },
      { type: 'join-succeeded', attempt: 1, session },
    ]);
    expect(state.screen).toBe('load-failed');
  });

  it('lets a later session rejection replace load-failed with the specific message', () => {
    const state = run([
      { type: 'assets-failed', attempt: 1 },
      { type: 'join-rejected', attempt: 1, reason: 'not-found' },
    ]);
    expect(state.screen).toBe('not-found');
  });

  it('times out to load-failed while assets are loading (Req 1.8)', () => {
    expect(run([{ type: 'load-timeout', attempt: 1 }]).screen).toBe('load-failed');
    expect(
      run([
        { type: 'join-succeeded', attempt: 1, session },
        { type: 'load-timeout', attempt: 1 },
      ]).screen,
    ).toBe('load-failed');
  });

  it('times out to join-failed when assets are in but the session never answered (Req 1.9)', () => {
    const state = run([
      { type: 'assets-loaded', attempt: 1 },
      { type: 'load-timeout', attempt: 1 },
    ]);
    expect(state.screen).toBe('join-failed');
  });

  it('ignores a timeout once the loader is gone', () => {
    const state = run([
      { type: 'assets-loaded', attempt: 1 },
      { type: 'join-succeeded', attempt: 1, session },
      { type: 'load-timeout', attempt: 1 },
    ]);
    expect(state.screen).toBe('customizer');
  });

  it('retry from an error screen starts a fresh attempt on the loader', () => {
    const failed = run([
      { type: 'assets-loaded', attempt: 1 },
      { type: 'join-rejected', attempt: 1, reason: 'join-failed' },
    ]);
    const retried = arrivalReducer(failed, { type: 'retry' });
    expect(retried).toEqual({ ...initialArrivalState, attempt: 2 });
  });

  it('ignores results from an earlier attempt', () => {
    const retried = run([{ type: 'assets-failed', attempt: 1 }, { type: 'retry' }]);
    const stale = run(
      [
        { type: 'join-rejected', attempt: 1, reason: 'access-denied' },
        { type: 'assets-loaded', attempt: 1 },
        { type: 'join-succeeded', attempt: 1, session },
      ],
      retried,
    );
    expect(stale).toBe(retried);
  });

  it('ignores retry and step events outside the screens they belong to', () => {
    expect(arrivalReducer(initialArrivalState, { type: 'retry' })).toBe(initialArrivalState);
    expect(arrivalReducer(initialArrivalState, { type: 'mirror-done', media })).toBe(
      initialArrivalState,
    );
    expect(
      arrivalReducer(initialArrivalState, { type: 'customizer-done', displayName: 'Boo' }),
    ).toBe(initialArrivalState);
    const world = run([
      { type: 'join-succeeded', attempt: 1, session },
      { type: 'assets-loaded', attempt: 1 },
      { type: 'customizer-done', displayName: 'Casper' },
      { type: 'mirror-done', media },
    ]);
    expect(arrivalReducer(world, { type: 'retry' })).toBe(world);
    expect(arrivalReducer(world, { type: 'assets-failed', attempt: 1 })).toBe(world);
  });

  it('carries the saved name and Avatar_Config into the session (Req 3.4)', () => {
    const look = {
      body: 'witch',
      outfit: 'hoodie',
      head: 'top-hat',
      accessory: 'scarf',
      tint: 'magenta',
      aura: 'bats',
    } as const;
    const mirror = run([
      { type: 'join-succeeded', attempt: 1, session },
      { type: 'assets-loaded', attempt: 1 },
      { type: 'customizer-done', displayName: 'Casper', avatarConfig: look },
    ]);
    expect(mirror.screen).toBe('mirror');
    expect(mirror.displayName).toBe('Casper');
    expect(mirror.session?.user).toEqual({ id: 'u1', displayName: 'Casper', avatarConfig: look });
  });

  it('classifies error screens', () => {
    expect(SUCCESS_PATH.some(isErrorScreen)).toBe(false);
    expect(isErrorScreen('load-failed')).toBe(true);
  });
});
