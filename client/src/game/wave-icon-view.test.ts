import { describe, expect, it } from 'vitest';
import { QUICK_ICON_X, QUICK_ICON_Y, WAVE_TEXTURE_KEY } from './quick-icons';
import { recordingFactory } from './test-icons';
import { WaveIconView } from './wave-icon-view';

const avatarsAt = (entries: Record<string, { x: number; y: number }>) =>
  new Map(Object.entries(entries));

describe('WaveIconView (Req 44.2, 44.6)', () => {
  it('draws the wave icon over the sender and removes it after 2 s', () => {
    const { factory, made, live } = recordingFactory();
    const view = new WaveIconView(factory);
    const avatars = avatarsAt({ ann: { x: 64, y: 96 } });
    view.show('ann', 1000);
    view.update(1000, false, avatars);
    expect(made).toHaveLength(1);
    expect(made[0]!.texture).toBe(WAVE_TEXTURE_KEY);
    expect(made[0]!.x).toBe(64 + QUICK_ICON_X);
    expect(made[0]!.y).toBe(96 + QUICK_ICON_Y);
    view.update(2900, false, avatars);
    expect(live()).toHaveLength(1);
    view.update(3000, false, avatars);
    expect(live()).toHaveLength(0);
    expect(view.size).toBe(0);
  });

  it('follows the Avatar as it moves', () => {
    const { factory, made } = recordingFactory();
    const view = new WaveIconView(factory);
    const avatars = avatarsAt({ ann: { x: 0, y: 0 } });
    view.show('ann', 0);
    avatars.get('ann')!.x = 40;
    view.update(10, true, avatars);
    expect(made[0]!.x).toBe(40 + QUICK_ICON_X);
  });

  it('stays still in Lights_On_Mode', () => {
    const { factory, made } = recordingFactory();
    const view = new WaveIconView(factory);
    const avatars = avatarsAt({ ann: { x: 32, y: 32 } });
    view.show('ann', 0);
    const xs = new Set<number>();
    const ys = new Set<number>();
    for (let t = 0; t < 2000; t += 16) {
      view.update(t, true, avatars);
      xs.add(made[0]!.x);
      ys.add(made[0]!.y);
    }
    expect(xs.size).toBe(1);
    expect(ys.size).toBe(1);
    expect(made[0]!.alpha).toBe(1);
  });

  it('restarts the timer on a second wave instead of adding an icon', () => {
    const { factory, made, live } = recordingFactory();
    const view = new WaveIconView(factory);
    const avatars = avatarsAt({ ann: { x: 0, y: 0 } });
    view.show('ann', 0);
    view.show('ann', 1500);
    view.update(2500, false, avatars);
    expect(made).toHaveLength(1);
    expect(live()).toHaveLength(1);
    view.update(3500, false, avatars);
    expect(live()).toHaveLength(0);
  });

  it('cleans up when the Avatar leaves and on destroy', () => {
    const { factory, live } = recordingFactory();
    const view = new WaveIconView(factory);
    const avatars = avatarsAt({ ann: { x: 0, y: 0 }, bo: { x: 32, y: 0 }, cy: { x: 64, y: 0 } });
    view.show('ann', 0);
    view.show('bo', 0);
    view.show('cy', 0);
    view.remove('ann');
    avatars.delete('bo');
    view.update(100, false, avatars);
    expect(live().length).toBe(1);
    view.destroy();
    expect(live()).toHaveLength(0);
  });

  it('draws nothing when the texture is missing', () => {
    const { factory } = recordingFactory([WAVE_TEXTURE_KEY]);
    const view = new WaveIconView(factory);
    view.show('ann', 0);
    expect(view.size).toBe(0);
  });
});
