import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from './bus';
import { attachTrickOrTreat, treatLetterText, trickLetterText } from './trick-or-treat';

function setup(lightsOn = false) {
  const bus = createEventBus<ClientEvents>();
  const notices: string[] = [];
  const reactions: string[] = [];
  let mists = 0;
  let bonus = 0;
  bus.on('world:notice', (e) => notices.push(e.message));
  bus.on('reaction:send', (e) => reactions.push(e.icon));
  bus.on('avatar:mist', () => mists++);
  const off = attachTrickOrTreat(bus, { addBonusCandy: () => bonus++, lightsOn: () => lightsOn });
  return { bus, notices, reactions, mists: () => mists, bonus: () => bonus, off };
}

describe('Trick or Treat on the knocker (Req 59.8, 59.9)', () => {
  it('a treat writes the letter, adds a bonus candy, and sends a Party reaction', () => {
    const t = setup();
    t.bus.emit('trickortreat:received', { fromName: 'Bo', choice: 'treat' });
    expect(t.notices).toEqual(['Bo gave you a treat! 🍬']);
    expect(t.bonus()).toBe(1);
    expect(t.reactions).toEqual(['party']);
    expect(t.mists()).toBe(0);
  });

  it('a trick writes the letter, mists the Avatar, and sends a Ghost reaction', () => {
    const t = setup();
    t.bus.emit('trickortreat:received', { fromName: 'Bo', choice: 'trick' });
    expect(t.notices).toEqual(['Bo played a trick on you! 🎃']);
    expect(t.mists()).toBe(1);
    expect(t.reactions).toEqual(['ghost']);
    expect(t.bonus()).toBe(0);
  });

  it('plays no mist in Lights_On_Mode', () => {
    const t = setup(true);
    t.bus.emit('trickortreat:received', { fromName: 'Bo', choice: 'trick' });
    expect(t.notices).toEqual(['Bo played a trick on you! 🎃']);
    expect(t.mists()).toBe(0);
  });

  it('names an unnamed sender and stops listening once detached', () => {
    expect(treatLetterText('')).toBe('Visitor gave you a treat! 🍬');
    expect(trickLetterText('')).toBe('Visitor played a trick on you! 🎃');
    const t = setup();
    t.off();
    t.bus.emit('trickortreat:received', { fromName: 'Bo', choice: 'treat' });
    expect(t.notices).toEqual([]);
  });
});
