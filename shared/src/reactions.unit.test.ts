import { describe, expect, it } from 'vitest';
import {
  REACTION_ICONS,
  reactionFloat,
  setReaction,
  summarizeReactions,
  type ReactionSet,
} from './reactions';

describe('REACTION_ICONS', () => {
  it('lists the six Reactions in the fixed order (Req 47.1)', () => {
    expect(REACTION_ICONS).toEqual(['heart', 'thumbs-up', 'laugh', 'clap', 'party', 'ghost']);
  });
});

describe('setReaction', () => {
  it('sets a Reaction and returns a new set without mutating the input', () => {
    const empty: ReactionSet = [];
    const next = setReaction(empty, 'u1', 'heart', true);
    expect(next).toEqual([{ userId: 'u1', icon: 'heart' }]);
    expect(empty).toEqual([]);
  });

  it('returns the same set when the request repeats the current state (Req 49.1)', () => {
    const one = setReaction([], 'u1', 'heart', true);
    expect(setReaction(one, 'u1', 'heart', true)).toBe(one);
    expect(setReaction(one, 'u1', 'clap', false)).toBe(one);
  });

  it('clears only the matching (user, icon) record', () => {
    let set: ReactionSet = [];
    set = setReaction(set, 'u1', 'heart', true);
    set = setReaction(set, 'u1', 'clap', true);
    set = setReaction(set, 'u2', 'heart', true);
    expect(setReaction(set, 'u1', 'heart', false)).toEqual([
      { userId: 'u1', icon: 'clap' },
      { userId: 'u2', icon: 'heart' },
    ]);
  });

  it('lets one User hold several Reactions at once (Req 49.2)', () => {
    let set: ReactionSet = [];
    for (const icon of REACTION_ICONS) set = setReaction(set, 'u1', icon, true);
    expect(set).toHaveLength(6);
  });
});

describe('summarizeReactions', () => {
  it('returns an empty summary for an empty set', () => {
    expect(summarizeReactions([])).toEqual([]);
  });

  it('lists held icons in the fixed order with sorted User ids', () => {
    let set: ReactionSet = [];
    set = setReaction(set, 'u2', 'ghost', true);
    set = setReaction(set, 'u3', 'heart', true);
    set = setReaction(set, 'u1', 'heart', true);
    set = setReaction(set, 'u1', 'laugh', true);
    expect(summarizeReactions(set)).toEqual([
      { icon: 'heart', userIds: ['u1', 'u3'] },
      { icon: 'laugh', userIds: ['u1'] },
      { icon: 'ghost', userIds: ['u2'] },
    ]);
  });
});

describe('reactionFloat', () => {
  it('rises 24 px while fading over 2 s without Lights_On (Req 47.4)', () => {
    expect(reactionFloat(0, false)).toEqual({ dy: 0, alpha: 1 });
    expect(reactionFloat(1000, false)).toEqual({ dy: 12, alpha: 0.5 });
    expect(reactionFloat(2000, false)).toEqual({ dy: 24, alpha: 0 });
    expect(reactionFloat(3000, false)).toEqual({ dy: 24, alpha: 0 });
  });

  it('stays in place and only fades under Lights_On (Req 47.7)', () => {
    expect(reactionFloat(0, true)).toEqual({ dy: 0, alpha: 1 });
    expect(reactionFloat(1000, true)).toEqual({ dy: 0, alpha: 0.5 });
    expect(reactionFloat(2000, true)).toEqual({ dy: 0, alpha: 0 });
    expect(reactionFloat(3000, true)).toEqual({ dy: 0, alpha: 0 });
  });

  it('treats negative and NaN times as 0', () => {
    expect(reactionFloat(-500, false)).toEqual({ dy: 0, alpha: 1 });
    expect(reactionFloat(Number.NaN, false)).toEqual({ dy: 0, alpha: 1 });
  });
});
