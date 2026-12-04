import { err, ok, type Result } from '@hollowmere/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArrivalController, type ArrivalDeps } from './arrival-controller';
import { LOAD_TIMEOUT_MS } from './arrival-machine';
import type { JoinedSession, JoinOutcome } from './join-api';

const session: JoinedSession = {
  spaceId: 'space-1',
  spaceName: 'Hollowmere Office',
  role: 'guest',
  reused: true,
  user: { id: 'u1', displayName: 'Casper', avatarConfig: null },
};

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A controller whose join and asset loads settle only when the test says so. */
function setup(spaceId: string | null = 'space-1') {
  const joins: Deferred<JoinOutcome>[] = [];
  const loads: Deferred<Result<unknown>>[] = [];
  const deps: ArrivalDeps = {
    spaceId,
    join: vi.fn(() => {
      const d = deferred<JoinOutcome>();
      joins.push(d);
      return d.promise;
    }),
    loadAssets: vi.fn(() => {
      const d = deferred<Result<unknown>>();
      loads.push(d);
      return d.promise;
    }),
  };
  const controller = new ArrivalController(deps);
  const screens: string[] = [];
  // Screen changes only; a state update that keeps the screen is not a new screen.
  controller.subscribe((s) => {
    if (s.screen !== (screens[screens.length - 1] ?? 'loader')) screens.push(s.screen);
  });
  return { controller, deps, joins, loads, screens };
}

/** Lets resolved promises run their `then` handlers. */
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ArrivalController', () => {
  it('shows the loader synchronously and starts the join and asset load together', () => {
    const { controller, deps } = setup();
    expect(controller.getState().screen).toBe('loader');
    controller.start();
    expect(deps.join).toHaveBeenCalledWith('space-1');
    expect(deps.loadAssets).toHaveBeenCalledTimes(1);
  });

  it('walks loader → customizer → mirror → world', async () => {
    const { controller, joins, loads, screens } = setup();
    controller.start();
    joins[0]!.resolve({ kind: 'joined', session });
    loads[0]!.resolve(ok(null));
    await flush();
    controller.completeCustomizer('Casper');
    const media = {
      cameraId: null,
      microphoneId: 'mic-1',
      speakerId: 'default',
      cameraOn: false,
      microphoneOn: true,
    };
    controller.completeMirror(media);
    expect(screens).toEqual(['customizer', 'mirror', 'world']);
    expect(controller.getState().session).toEqual(session);
    expect(controller.getState().media).toEqual(media);
  });

  it('replaces the loader with load-failed after 30 s, then retry restarts the load (Req 1.8)', async () => {
    const { controller, deps, joins, loads } = setup();
    controller.start();
    joins[0]!.resolve({ kind: 'joined', session });
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS - 1);
    expect(controller.getState().screen).toBe('loader');
    await vi.advanceTimersByTimeAsync(1);
    expect(controller.getState().screen).toBe('load-failed');

    // A load that finishes after the timeout does not bring the customizer up.
    loads[0]!.resolve(ok(null));
    await flush();
    expect(controller.getState().screen).toBe('load-failed');

    controller.retry();
    expect(controller.getState().screen).toBe('loader');
    expect(deps.loadAssets).toHaveBeenCalledTimes(2);
    expect(deps.join).toHaveBeenCalledTimes(2);
    joins[1]!.resolve({ kind: 'joined', session });
    loads[1]!.resolve(ok(null));
    await flush();
    expect(controller.getState().screen).toBe('customizer');
  });

  it('shows load-failed when an asset fails, and disarms the timeout', async () => {
    const { controller, loads, screens } = setup();
    controller.start();
    loads[0]!.resolve(err('http', 'Could not load maps/hollowmere-office.json: HTTP 500'));
    await flush();
    expect(controller.getState().screen).toBe('load-failed');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
    expect(screens).toEqual(['load-failed']);
  });

  it('treats a rejected asset promise as a failed load', async () => {
    const { controller, deps } = setup();
    deps.loadAssets = () => Promise.reject(new Error('boom'));
    controller.start();
    await flush();
    expect(controller.getState().screen).toBe('load-failed');
  });

  it.each([
    ['not-found', 'not-found'],
    ['access-denied', 'access-denied'],
    ['join-failed', 'join-failed'],
  ] as const)('shows %s from the Session_Service, never the customizer', async (reason, screen) => {
    const { controller, joins, loads, screens } = setup();
    controller.start();
    joins[0]!.resolve({ kind: 'rejected', reason });
    loads[0]!.resolve(ok(null));
    await flush();
    expect(controller.getState().screen).toBe(screen);
    expect(screens).not.toContain('customizer');
  });

  it('shows join-failed when the join request throws', async () => {
    const { controller, deps } = setup();
    deps.join = () => Promise.reject(new Error('offline'));
    controller.start();
    await flush();
    expect(controller.getState().screen).toBe('join-failed');
  });

  it('shows join-failed when assets loaded but the Session_Service never answers (Req 1.9)', async () => {
    const { controller, loads } = setup();
    controller.start();
    loads[0]!.resolve(ok(null));
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
    expect(controller.getState().screen).toBe('join-failed');
  });

  it('shows not-found for a malformed Invite_Link without calling the server (Req 1.3)', () => {
    const { controller, deps } = setup(null);
    controller.start();
    expect(controller.getState().screen).toBe('not-found');
    expect(deps.join).not.toHaveBeenCalled();
    expect(deps.loadAssets).not.toHaveBeenCalled();
    controller.retry();
    expect(controller.getState().screen).toBe('not-found');
    expect(deps.join).not.toHaveBeenCalled();
  });

  it('survives a StrictMode stop/start without sending the requests twice', async () => {
    const { controller, deps, joins, loads } = setup();
    controller.start();
    controller.stop();
    expect(vi.getTimerCount()).toBe(0);
    controller.start();
    expect(deps.join).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    joins[0]!.resolve({ kind: 'joined', session });
    loads[0]!.resolve(ok(null));
    await flush();
    expect(controller.getState().screen).toBe('customizer');
  });
});
