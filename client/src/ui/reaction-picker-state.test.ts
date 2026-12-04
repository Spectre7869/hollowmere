import { REACTION_ICONS } from '@hollowmere/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { ReactionPickerView } from './ReactionPicker';
import {
  CLOSED_PICKER,
  pickerOptions,
  pickerStep,
  type PickerAction,
  type PickerState,
} from './reaction-picker-state';

const run = (actions: PickerAction[], start: PickerState = CLOSED_PICKER) => {
  let state = start;
  const sent: string[] = [];
  for (const a of actions) {
    const step = pickerStep(state, a);
    state = step.state;
    if (step.send !== null) sent.push(step.send);
  }
  return { state, sent };
};
const key = (k: string): PickerAction => ({ type: 'key', key: k });

describe('reaction picker (Req 47.1, 47.9)', () => {
  it('lists the six Reactions in REACTION_ICONS order with keys 1–6', () => {
    expect(pickerOptions().map((o) => o.icon)).toEqual([...REACTION_ICONS]);
    expect(pickerOptions().map((o) => o.icon)).toEqual([
      'heart',
      'thumbs-up',
      'laugh',
      'clap',
      'party',
      'ghost',
    ]);
    expect(pickerOptions().map((o) => o.key)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('opens, moves with arrow keys, and sends with Enter, closing after', () => {
    const { state, sent } = run([
      { type: 'toggle' },
      key('ArrowRight'),
      key('ArrowRight'),
      key('Enter'),
    ]);
    expect(sent).toEqual(['laugh']);
    expect(state.open).toBe(false);
  });

  it('wraps around and supports Home and End', () => {
    expect(run([{ type: 'toggle' }, key('ArrowLeft')]).state.active).toBe(5);
    expect(run([{ type: 'toggle' }, key('End'), key('ArrowDown')]).state.active).toBe(0);
    expect(run([{ type: 'toggle' }, key('End'), key('Home'), key('ArrowUp')]).state.active).toBe(5);
  });

  it('closes on Escape without sending, and ignores keys while closed', () => {
    const escaped = run([{ type: 'toggle' }, key('ArrowRight'), key('Escape')]);
    expect(escaped).toEqual({ state: CLOSED_PICKER, sent: [] });
    expect(pickerStep(CLOSED_PICKER, key('Enter'))).toEqual({
      state: CLOSED_PICKER,
      send: null,
      handled: false,
    });
  });

  it('sends a clicked option within 2 activations and closes', () => {
    const { state, sent } = run([{ type: 'toggle' }, { type: 'send', index: 5 }]);
    expect(sent).toEqual(['ghost']);
    expect(state.open).toBe(false);
  });

  it('renders the trigger and, when open, six named options in order', () => {
    const closed = renderToStaticMarkup(
      createElement(ReactionPickerView, { state: CLOSED_PICKER, dispatch: () => undefined }),
    );
    expect(closed).toContain('aria-label="Reactions"');
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain('role="menuitem"');
    const open = renderToStaticMarkup(
      createElement(ReactionPickerView, {
        state: { open: true, active: 2 },
        dispatch: () => undefined,
      }),
    );
    const icons = [...open.matchAll(/data-icon="([a-z-]+)"/g)].map((m) => m[1]);
    expect(icons).toEqual([...REACTION_ICONS]);
    expect(open).toContain('aria-label="Send Laugh reaction"');
    expect(open.match(/tabindex="0"/g)).toHaveLength(1);
  });
});

describe('reaction tray closing (Req 57.8)', () => {
  const open: PickerState = { open: true, active: 2 };

  it('closes on a press outside the tray and its trigger', () => {
    const step = pickerStep(open, { type: 'press', inside: false });
    expect(step.state).toEqual(CLOSED_PICKER);
    expect(step.send).toBeNull();
    expect(step.handled).toBe(true);
  });

  it('stays open for a press inside, and ignores presses while closed', () => {
    expect(pickerStep(open, { type: 'press', inside: true }).state).toBe(open);
    expect(pickerStep(CLOSED_PICKER, { type: 'press', inside: false }).handled).toBe(false);
  });

  it('closes after a Reaction is sent', () => {
    expect(run([{ type: 'toggle' }, { type: 'send', index: 0 }])).toEqual({
      state: CLOSED_PICKER,
      sent: ['heart'],
    });
  });
});
