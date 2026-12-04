import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { err, type AvatarConfig } from '@hollowmere/shared';
import { offlineAvatarAssets } from '../avatar/test-catalog';
import {
  AvatarCustomizer,
  AvatarCustomizerView,
  NAME_RULE_TEXT,
  SUMMONING_STEP,
} from './AvatarCustomizer';
import styles from '../styles.css?raw';
import {
  customizerReducer,
  initialCustomizerState,
  type CustomizerState,
} from './customizer-state';
import { SAVE_FAILED_MESSAGE } from './profile-api';

const avatar = offlineAvatarAssets();
const parts = avatar.catalog.parts;
const LOOK: AvatarConfig = {
  body: 'porcelainDoll',
  outfit: 'bat-sweater',
  head: 'headphones',
  accessory: 'glasses',
  tint: 'teal-carpet-light',
  aura: 'greenGlow',
};
const noop = () => {};

const renderScreen = (user: { displayName: string | null; avatarConfig: unknown }) =>
  renderToStaticMarkup(
    <AvatarCustomizer
      user={user}
      avatar={avatar}
      save={async () => err('profile', SAVE_FAILED_MESSAGE)}
      onSaved={noop}
      rng={{ next: () => 0.99 }}
    />,
  );

const renderView = (state: CustomizerState) =>
  renderToStaticMarkup(
    <AvatarCustomizerView
      state={state}
      avatar={avatar}
      onName={noop}
      onSelect={noop}
      onRandomize={noop}
      onSubmit={noop}
    />,
  );

/** The checked radio value in each selector, by part. */
function checkedParts(html: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of html.matchAll(/<fieldset[^>]*data-part="([a-z]+)"[\s\S]*?<\/fieldset>/g)) {
    const radios = [...m[0].matchAll(/<input type="radio"[^>]*>/g)].map((r) => r[0]);
    out[m[1]!] = radios
      .filter((r) => r.includes('checked=""'))
      .map((r) => /value="([^"]+)"/.exec(r)![1]!);
    out[`${m[1]!}#count`] = [String(radios.length)];
  }
  return out;
}

const sealDisabled = (html: string) =>
  /<button[^>]*disabled=""[^>]*class="wax-seal-button"/.test(html);

describe('AvatarCustomizer', () => {
  it('offers six selectors with one option checked in each (Req 3.1, 3.2)', () => {
    const parts = checkedParts(renderScreen({ displayName: 'Casper', avatarConfig: LOOK }));
    expect(parts).toEqual({
      body: ['porcelainDoll'],
      'body#count': ['8'],
      outfit: ['bat-sweater'],
      'outfit#count': ['6'],
      head: ['headphones'],
      'head#count': ['6'],
      accessory: ['glasses'],
      'accessory#count': ['6'],
      tint: ['teal-carpet-light'],
      'tint#count': [String(avatar.catalog.tints.length)],
      aura: ['greenGlow'],
      'aura#count': ['6'],
    });
  });

  it('preselects the saved name and look, with save enabled (Req 3.11)', () => {
    const html = renderScreen({ displayName: 'Casper', avatarConfig: LOOK });
    expect(html).toContain('value="Casper"');
    expect(html).toContain('Cursed Porcelain Doll');
    expect(sealDisabled(html)).toBe(false);
    expect(html).not.toContain(NAME_RULE_TEXT);
    // Exactly one wax-seal primary button; Randomize is a secondary button.
    expect(html.match(/class="wax-seal-button"/g)).toHaveLength(1);
    expect(html).toContain('class="haunted-button"');
  });

  it('preselects a random valid look and disables save until a name is typed (Req 3.6, 3.7)', () => {
    const html = renderScreen({ displayName: null, avatarConfig: null });
    const last = (list: readonly string[]) => list[list.length - 1]!;
    const parts = checkedParts(html);
    expect(parts['body']).toEqual([last(avatar.catalog.parts.bodies)]);
    expect(parts['aura']).toEqual([last(avatar.catalog.parts.auras)]);
    expect(sealDisabled(html)).toBe(true);
    expect(html).toContain(NAME_RULE_TEXT);
    expect(NAME_RULE_TEXT).toBe('Your name must be 1 to 32 characters.');
  });

  it('shows the rule and disables save for a name over 32 characters (Req 3.6)', () => {
    const base = initialCustomizerState({ displayName: 'x', avatarConfig: LOOK }, parts, {
      next: () => 0,
    });
    const html = renderView(customizerReducer(parts, base, { type: 'name', name: 'y'.repeat(33) }));
    expect(sealDisabled(html)).toBe(true);
    expect(html).toContain(NAME_RULE_TEXT);
    expect(html).toContain('aria-invalid="true"');
  });

  it('keeps every selection and the name after a storage failure, with save enabled (Req 3.13)', () => {
    let state = initialCustomizerState({ displayName: 'Casper', avatarConfig: LOOK }, parts, {
      next: () => 0,
    });
    state = customizerReducer(parts, state, { type: 'select', part: 'outfit', id: 'robe' });
    state = customizerReducer(parts, state, { type: 'save-start' });
    state = customizerReducer(parts, state, { type: 'save-failed', message: SAVE_FAILED_MESSAGE });
    const html = renderView(state);
    expect(html).toContain('role="alert"');
    expect(html).toContain(SAVE_FAILED_MESSAGE);
    expect(html).toContain('value="Casper"');
    expect(checkedParts(html)['outfit']).toEqual(['robe']);
    expect(checkedParts(html)['body']).toEqual(['porcelainDoll']);
    expect(sealDisabled(html)).toBe(false);
  });

  it('disables save and shows progress while saving', () => {
    const state = customizerReducer(
      parts,
      initialCustomizerState({ displayName: 'Casper', avatarConfig: LOOK }, parts, {
        next: () => 0,
      }),
      { type: 'save-start' },
    );
    const html = renderView(state);
    expect(sealDisabled(html)).toBe(true);
    expect(html).toContain('Saving…');
  });
});

describe('Summoning card footer (Req 62.4)', () => {
  it('keeps Continue in a footer after the scrolling body, with the step label', () => {
    const html = renderScreen({ displayName: 'Ada', avatarConfig: null });
    const body = html.indexOf('class="customizer arrival-card__body"');
    const footer = html.indexOf('class="arrival-card__footer"');
    expect(body).toBeGreaterThan(0);
    expect(footer).toBeGreaterThan(body);
    expect(html.slice(footer)).toMatch(/class="wax-seal-button"[\s\S]*<span>Continue<\/span>/);
    expect(html.slice(0, footer)).not.toContain('<span>Continue</span>');
    expect(SUMMONING_STEP).toBe('1 of 2');
    expect(html).toContain(`<span class="panel-header__step">${SUMMONING_STEP}</span>`);
  });

  it('scrolls the body while the footer stays in view above the safe area', () => {
    expect(/\.arrival-card__body \{[^}]*\}/.exec(styles)?.[0]).toMatch(/overflow-y: auto/);
    const footer = /\.arrival-card__footer \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(footer).toMatch(/flex: none/);
    expect(footer).toMatch(/env\(safe-area-inset-bottom, 0px\)/);
    expect(/\.arrival-card \{[^}]*\}/.exec(styles)?.[0]).toMatch(
      /max-height: calc\(100dvh - 220px\)/,
    );
  });
});
