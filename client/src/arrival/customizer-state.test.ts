import { describe, expect, it } from 'vitest';
import { isValidAvatarConfig, serializeAvatar, type AvatarConfig } from '@hollowmere/shared';
import { realCatalog } from '../avatar/test-catalog';
import {
  canSave,
  customizerReducer,
  initialCustomizerState,
  savedAvatarConfig,
  validName,
  type CustomizerState,
} from './customizer-state';

const parts = realCatalog().parts;
const zero = { next: () => 0 };
const LOOK: AvatarConfig = {
  body: 'vampire',
  outfit: 'cape',
  head: 'devil-horns',
  accessory: 'candy-bucket',
  tint: 'lichen-green',
  aura: 'embers',
};

const fresh = (name: string | null = 'Casper', avatarConfig: unknown = LOOK): CustomizerState =>
  initialCustomizerState({ displayName: name, avatarConfig }, parts, zero);

describe('initialCustomizerState', () => {
  it('preselects the saved name and Avatar_Config (Req 3.11)', () => {
    expect(fresh()).toEqual({ name: 'Casper', config: LOOK, saving: false, error: null });
    expect(fresh('Casper', serializeAvatar(LOOK)).config).toEqual(LOOK);
  });

  it('preselects a random valid config when none is saved or the saved one is invalid (Req 3.7)', () => {
    for (const saved of [null, undefined, { ...LOOK, outfit: 'gone' }, '{"body":', 42]) {
      const state = initialCustomizerState({ displayName: null, avatarConfig: saved }, parts, zero);
      expect(state.name).toBe('');
      expect(isValidAvatarConfig(state.config, parts)).toBe(true);
      expect(state.config.body).toBe(parts.bodies[0]);
    }
    expect(savedAvatarConfig({ ...LOOK, extra: 1 }, parts)).toBeNull();
  });
});

describe('customizerReducer', () => {
  it('changes one part at a time and ignores ids outside the catalog (Req 3.1)', () => {
    let s = customizerReducer(parts, fresh(), { type: 'select', part: 'head', id: 'witch-hat' });
    expect(s.config).toEqual({ ...LOOK, head: 'witch-hat' });
    const same = customizerReducer(parts, s, { type: 'select', part: 'aura', id: 'lasers' });
    expect(same).toBe(s);
    s = customizerReducer(parts, s, { type: 'select', part: 'tint', id: 'candle-orange' });
    expect(s.config.tint).toBe('lichen-green');
  });

  it('applies a valid random config only', () => {
    const s = fresh();
    expect(
      customizerReducer(parts, s, { type: 'randomize', config: { ...LOOK, body: 'bedsheet' } })
        .config.body,
    ).toBe('bedsheet');
    const bad = { ...LOOK, accessory: 'nope' };
    expect(customizerReducer(parts, s, { type: 'randomize', config: bad })).toBe(s);
  });

  it('disables save for names outside the 1–32 rule (Req 3.6)', () => {
    for (const name of ['', '   ', 'x'.repeat(33)]) {
      const s = customizerReducer(parts, fresh(), { type: 'name', name });
      expect(validName(s)).toBeNull();
      expect(canSave(s)).toBe(false);
      expect(customizerReducer(parts, s, { type: 'save-start' })).toBe(s);
    }
    const ok = customizerReducer(parts, fresh(), { type: 'name', name: `  ${'x'.repeat(32)}  ` });
    expect(validName(ok)).toBe('x'.repeat(32));
    expect(canSave(ok)).toBe(true);
  });

  it('keeps the name and selections after a storage failure and allows a retry (Req 3.13)', () => {
    const picked = customizerReducer(parts, fresh(), {
      type: 'select',
      part: 'body',
      id: 'zombie',
    });
    const saving = customizerReducer(parts, picked, { type: 'save-start' });
    expect(saving.saving).toBe(true);
    expect(canSave(saving)).toBe(false);
    const failed = customizerReducer(parts, saving, {
      type: 'save-failed',
      message: 'Saving failed',
    });
    expect(failed).toEqual({ ...picked, error: 'Saving failed' });
    expect(canSave(failed)).toBe(true);
    expect(customizerReducer(parts, failed, { type: 'name', name: 'Mort' }).error).toBeNull();
  });
});
