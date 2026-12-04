/**
 * Trick or Treat on the knocker's client (Req 59.8, 59.9). A treat writes a letter, adds a
 * bonus candy, and sends a Party reaction; a trick writes a letter, plays the
 * dissolve-into-mist effect on the local Avatar (not in Lights_On_Mode), and sends a Ghost
 * reaction. The sounds are wired with the other UI sounds in `audio-runtime.ts`, so they
 * follow the UI sounds switch.
 */
import type { TrickOrTreatReceived } from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from './bus';
import { UNKNOWN_SENDER } from './chat/chat-center';

/** The knocker's letter for a treat (Req 59.8). */
export function treatLetterText(fromName: string): string {
  return `${fromName || UNKNOWN_SENDER} gave you a treat! 🍬`;
}

/** The knocker's letter for a trick (Req 59.8). */
export function trickLetterText(fromName: string): string {
  return `${fromName || UNKNOWN_SENDER} played a trick on you! 🎃`;
}

export interface TrickOrTreatDeps {
  /** Adds one bonus candy to the Candy Hunt (Req 59.8). */
  addBonusCandy(): void;
  /** Lights_On_Mode: a trick shows the letter only (Req 59.9). */
  lightsOn(): boolean;
}

/** Applies one answer to the local User's Knock. */
export function applyTrickOrTreat(
  bus: EventBus<ClientEvents>,
  deps: TrickOrTreatDeps,
  e: TrickOrTreatReceived,
): void {
  if (e.choice === 'treat') {
    bus.emit('world:notice', { message: treatLetterText(e.fromName) });
    deps.addBonusCandy();
    bus.emit('reaction:send', { icon: 'party' });
    return;
  }
  bus.emit('world:notice', { message: trickLetterText(e.fromName) });
  if (!deps.lightsOn()) bus.emit('avatar:mist', {});
  bus.emit('reaction:send', { icon: 'ghost' });
}

/** Listens for `trickortreat:received`; returns the detach function. */
export function attachTrickOrTreat(
  bus: EventBus<ClientEvents>,
  deps: TrickOrTreatDeps,
): Unsubscribe {
  return bus.on('trickortreat:received', (e) => applyTrickOrTreat(bus, deps, e));
}
