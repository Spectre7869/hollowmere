import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import type { FocusTarget } from '../game/text-focus';
import { attachReactionKeys, reactionForKey, type ReactionKeyTarget } from './reaction-keys';

const body: FocusTarget = { tagName: 'BODY' };

describe('reactionForKey (Req 47.2)', () => {
  it('maps keys 1–6 to the Reactions in order; key 3 is laugh', () => {
    expect(['1', '2', '3', '4', '5', '6'].map((key) => reactionForKey({ key }, body))).toEqual([
      'heart',
      'thumbs-up',
      'laugh',
      'clap',
      'party',
      'ghost',
    ]);
    expect(reactionForKey({ key: '3' }, null)).toBe('laugh');
  });

  it('ignores other keys', () => {
    for (const key of ['0', '7', 'a', 'Enter', '33'])
      expect(reactionForKey({ key }, body)).toBeNull();
  });

  it('treats the keys as text while a text field has focus', () => {
    for (const focused of [
      { tagName: 'INPUT', type: 'text' },
      { tagName: 'INPUT' },
      { tagName: 'TEXTAREA' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      expect(reactionForKey({ key: '3' }, focused)).toBeNull();
    }
    expect(reactionForKey({ key: '3' }, { tagName: 'BUTTON' })).toBe('laugh');
  });

  it('ignores modifier keys and auto-repeat', () => {
    for (const mod of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey', 'repeat'] as const) {
      expect(reactionForKey({ key: '3', [mod]: true }, body)).toBeNull();
    }
  });
});

describe('attachReactionKeys', () => {
  function fakeTarget(active: FocusTarget | null) {
    let listener: ((e: KeyboardEvent) => void) | null = null;
    const target: ReactionKeyTarget = {
      addEventListener: (_t, l) => (listener = l),
      removeEventListener: (_t, l) => {
        if (listener === l) listener = null;
      },
      activeElement: active,
    };
    const press = (init: Partial<KeyboardEvent>) => {
      let prevented = false;
      listener?.({
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        shiftKey: false,
        repeat: false,
        defaultPrevented: false,
        preventDefault: () => (prevented = true),
        ...init,
      } as KeyboardEvent);
      return prevented;
    };
    return { target, press };
  }

  it('emits reaction:send for key 3 and stops after detaching', () => {
    const bus = createEventBus<ClientEvents>();
    const sent: string[] = [];
    bus.on('reaction:send', ({ icon }) => sent.push(icon));
    const { target, press } = fakeTarget(body);
    const off = attachReactionKeys(bus, target);
    expect(press({ key: '3' })).toBe(true);
    expect(press({ key: '3', ctrlKey: true })).toBe(false);
    off();
    press({ key: '1' });
    expect(sent).toEqual(['laugh']);
  });

  it('sends nothing while a text field has focus', () => {
    const bus = createEventBus<ClientEvents>();
    const sent: string[] = [];
    bus.on('reaction:send', ({ icon }) => sent.push(icon));
    const { target, press } = fakeTarget({ tagName: 'INPUT', type: 'text' });
    attachReactionKeys(bus, target);
    expect(press({ key: '3' })).toBe(false);
    expect(sent).toEqual([]);
  });
});
