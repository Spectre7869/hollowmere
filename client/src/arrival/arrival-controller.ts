/**
 * Runs the arrival flow: starts the join request and the Space asset load together, arms
 * the 30-second load timeout, and feeds the results into `arrivalReducer`. Timers and I/O
 * are injected so the flow can be tested with fake timers and stub loaders.
 */
import type { AvatarConfig, Result } from '@hollowmere/shared';
import {
  arrivalReducer,
  initialArrivalState,
  LOAD_TIMEOUT_MS,
  type ArrivalEvent,
  type ArrivalState,
} from './arrival-machine';
import type { JoinOutcome } from './join-api';
import type { MediaSelection } from './mirror-state';

export interface ArrivalDeps {
  /** Space id from the Invite_Link, or null when the link is malformed. */
  spaceId: string | null;
  join(spaceId: string): Promise<JoinOutcome>;
  /** Loads the Space assets; an error Result (or a rejection) means the load failed. */
  loadAssets(): Promise<Result<unknown>>;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  timeoutMs?: number;
}

export type ArrivalListener = (state: ArrivalState) => void;

export class ArrivalController {
  private state: ArrivalState = initialArrivalState;
  private readonly listeners = new Set<ArrivalListener>();
  private timer: unknown = null;
  private running = false;
  /** Attempt whose join and asset requests have been sent. */
  private requestedAttempt = 0;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly deps: ArrivalDeps) {
    this.setTimer = deps.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    this.clearTimer =
      deps.clearTimeout ??
      ((h) => globalThis.clearTimeout(h as ReturnType<typeof globalThis.setTimeout>));
  }

  getState = (): ArrivalState => this.state;

  subscribe = (listener: ArrivalListener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Starts the first load attempt. Starting again after `stop` (as React StrictMode does)
   * re-arms the timeout without sending the requests a second time.
   */
  start(): void {
    if (this.running) return;
    this.running = true;
    if (this.state.screen === 'loader') this.beginAttempt();
  }

  /** Stops the timeout. Requests already sent still update the state when they settle. */
  stop(): void {
    this.running = false;
    this.cancelTimer();
  }

  /** Retry action of every error screen: restarts the whole load (Req 1.8, 1.9). */
  retry(): void {
    const before = this.state.attempt;
    this.dispatch({ type: 'retry' });
    if (this.state.attempt !== before) this.beginAttempt();
  }

  completeCustomizer(displayName: string, avatarConfig?: AvatarConfig): void {
    this.dispatch({ type: 'customizer-done', displayName, avatarConfig });
  }

  completeMirror(media: MediaSelection): void {
    this.dispatch({ type: 'mirror-done', media });
  }

  private beginAttempt(): void {
    const attempt = this.state.attempt;
    const { spaceId } = this.deps;
    if (spaceId === null) {
      // A malformed Invite_Link never reaches the Session_Service (Req 1.3).
      this.dispatch({ type: 'join-rejected', attempt, reason: 'not-found' });
      return;
    }

    this.cancelTimer();
    this.timer = this.setTimer(() => {
      this.timer = null;
      this.dispatch({ type: 'load-timeout', attempt });
    }, this.deps.timeoutMs ?? LOAD_TIMEOUT_MS);

    if (this.requestedAttempt === attempt) return;
    this.requestedAttempt = attempt;

    void this.deps.join(spaceId).then(
      (outcome) =>
        this.dispatch(
          outcome.kind === 'joined'
            ? { type: 'join-succeeded', attempt, session: outcome.session }
            : { type: 'join-rejected', attempt, reason: outcome.reason },
        ),
      () => this.dispatch({ type: 'join-rejected', attempt, reason: 'join-failed' }),
    );

    void this.deps.loadAssets().then(
      (result) => this.dispatch({ type: result.ok ? 'assets-loaded' : 'assets-failed', attempt }),
      () => this.dispatch({ type: 'assets-failed', attempt }),
    );
  }

  private dispatch(event: ArrivalEvent): void {
    const next = arrivalReducer(this.state, event);
    if (next === this.state) return;
    this.state = next;
    // The timeout only guards the loader; any other screen disarms it.
    if (next.screen !== 'loader') this.cancelTimer();
    for (const listener of [...this.listeners]) listener(next);
  }

  private cancelTimer(): void {
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
  }
}
