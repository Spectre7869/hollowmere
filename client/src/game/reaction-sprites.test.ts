import { describe, expect, it } from 'vitest';
import { REACTION_FLOAT_RISE } from '@hollowmere/shared';
import {
  QUICK_ICON_X,
  QUICK_ICON_Y,
  REACTION_STACK_LIMIT,
  reactionSlotOffset,
  reactionTextureKey,
} from './quick-icons';
import { ReactionSprites } from './reaction-sprites';
import { recordingFactory } from './test-icons';

const AVATAR = { x: 100, y: 200 };
const avatars = () => new Map([['ann', { ...AVATAR }]]);

describe('ReactionSprites (Req 47.4, 47.5, 47.7)', () => {
  it('floats up 24 px and fades out over 2 s, then removes the icon', () => {
    const { factory, made, live } = recordingFactory();
    const view = new ReactionSprites(factory);
    const where = avatars();
    view.show('ann', 'r1', 'heart', 1000);
    view.update(1000, false, where);
    const icon = made[0]!;
    expect(icon.texture).toBe(reactionTextureKey('heart'));
    expect(icon.x).toBe(AVATAR.x + QUICK_ICON_X + reactionSlotOffset(0));
    expect(icon.y).toBe(AVATAR.y + QUICK_ICON_Y);
    expect(icon.alpha).toBe(1);
    view.update(2000, false, where);
    expect(icon.y).toBe(AVATAR.y + QUICK_ICON_Y - REACTION_FLOAT_RISE / 2);
    expect(icon.alpha).toBeCloseTo(0.5);
    view.update(2900, false, where);
    expect(live()).toHaveLength(1);
    view.update(3000, false, where);
    expect(live()).toHaveLength(0);
    expect(view.count('ann')).toBe(0);
  });

  it('in Lights_On_Mode stays at its start and only fades, steadily', () => {
    const { factory, made } = recordingFactory();
    const view = new ReactionSprites(factory);
    const where = avatars();
    view.show('ann', 'r1', 'ghost', 0);
    let lastAlpha = 1;
    for (let t = 0; t < 2000; t += 16) {
      view.update(t, true, where);
      expect(made[0]!.y).toBe(AVATAR.y + QUICK_ICON_Y);
      expect(made[0]!.x).toBe(AVATAR.x + QUICK_ICON_X);
      expect(made[0]!.alpha).toBeLessThanOrEqual(lastAlpha);
      lastAlpha = made[0]!.alpha;
    }
    expect(lastAlpha).toBeLessThan(0.05);
  });

  it('shows up to 6 at once, each at its own offset, and drops the oldest for a 7th', () => {
    const { factory, made, live } = recordingFactory();
    const view = new ReactionSprites(factory);
    const where = avatars();
    for (let i = 0; i < REACTION_STACK_LIMIT; i++) view.show('ann', `r${i}`, 'clap', i * 10);
    view.update(60, false, where);
    expect(view.count('ann')).toBe(6);
    expect(new Set(live().map((i) => i.x)).size).toBe(6);

    view.show('ann', 'r6', 'party', 70);
    expect(view.count('ann')).toBe(6);
    expect(made[0]!.destroyed).toBe(true);
    expect(view.shownOver('ann').map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
    view.update(80, false, where);
    expect(new Set(live().map((i) => i.x)).size).toBe(6);
  });

  it('keeps distinct offsets after earlier Reactions expire', () => {
    const { factory, live } = recordingFactory();
    const view = new ReactionSprites(factory);
    const where = avatars();
    for (let i = 0; i < 4; i++) view.show('ann', `a${i}`, 'laugh', i * 600);
    // At 2100 ms only a1..a3 remain (a0 expired at 2000); add three more.
    view.update(2100, false, where);
    for (let i = 0; i < 3; i++) view.show('ann', `b${i}`, 'laugh', 2100 + i);
    view.update(2110, false, where);
    expect(view.count('ann')).toBe(6);
    expect(new Set(view.shownOver('ann').map((r) => r.slot)).size).toBe(6);
    expect(new Set(live().map((i) => i.x)).size).toBe(6);
  });

  it('ignores a repeated Reaction id', () => {
    const { factory, made } = recordingFactory();
    const view = new ReactionSprites(factory);
    view.show('ann', 'r1', 'heart', 0);
    view.show('ann', 'r1', 'heart', 5);
    expect(made).toHaveLength(1);
  });

  it('removes every Reaction when the Avatar leaves, and on destroy', () => {
    const { factory, live } = recordingFactory();
    const view = new ReactionSprites(factory);
    const where = new Map([
      ['ann', { x: 0, y: 0 }],
      ['bo', { x: 32, y: 0 }],
      ['cy', { x: 64, y: 0 }],
    ]);
    for (const user of ['ann', 'bo', 'cy']) {
      view.show(user, `${user}1`, 'heart', 0);
      view.show(user, `${user}2`, 'heart', 1);
    }
    view.remove('ann');
    expect(view.count('ann')).toBe(0);
    where.delete('bo');
    view.update(10, false, where);
    expect(view.count('bo')).toBe(0);
    expect(live()).toHaveLength(2);
    view.destroy();
    expect(live()).toHaveLength(0);
    expect(view.count('cy')).toBe(0);
  });
});
