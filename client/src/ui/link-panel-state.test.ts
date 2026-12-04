import { describe, expect, it } from 'vitest';
import {
  LINK_LOAD_TIMEOUT_MS,
  linkNewTabUrl,
  linkPanelReducer,
  linkTimeoutDelay,
  openLinkPanel,
  type LinkPanelState,
} from './link-panel-state';

const APP = 'https://hollowmere.example';
const URL_OK = 'https://example.com/page';
const T0 = 1_000;

const loading = (): LinkPanelState => openLinkPanel(URL_OK, T0, APP);

describe('openLinkPanel (Req 24.1, 24.5)', () => {
  it('starts loading a valid https URL on another origin', () => {
    expect(loading()).toEqual({ kind: 'loading', url: URL_OK, openedAt: T0 });
    expect(linkNewTabUrl(loading())).toBe(URL_OK);
  });

  it('is unavailable, with no new-tab URL, for a missing, empty, non-https, or too long URL', () => {
    const tooLong = 'https://example.com/' + 'a'.repeat(2029);
    expect(tooLong.length).toBe(2049);
    for (const url of [undefined, '', 'http://example.com', 'javascript:alert(1)', tooLong]) {
      const state = openLinkPanel(url, T0, APP);
      expect(state, String(url)).toEqual({ kind: 'unavailable' });
      expect(linkNewTabUrl(state)).toBeNull();
      expect(linkTimeoutDelay(state, T0)).toBeNull();
    }
  });

  it('never frames a URL on the app origin, but keeps the new-tab action', () => {
    const state = openLinkPanel(`${APP}/s/abc`, T0, APP);
    expect(state).toEqual({ kind: 'blocked', url: `${APP}/s/abc`, reason: 'same-origin' });
    expect(linkNewTabUrl(state)).toBe(`${APP}/s/abc`);
    // Same host on another port is another origin.
    expect(openLinkPanel(`${APP}:8443/`, T0, APP).kind).toBe('loading');
  });
});

describe('linkPanelReducer (Req 24.3)', () => {
  it('becomes loaded on a cross-origin load inside the 10 s window', () => {
    const next = linkPanelReducer(loading(), {
      type: 'load',
      at: T0 + LINK_LOAD_TIMEOUT_MS - 1,
      readable: false,
    });
    expect(next).toEqual({ kind: 'loaded', url: URL_OK });
  });

  it('shows the fallback when the loaded frame is readable (refused, left blank)', () => {
    expect(linkPanelReducer(loading(), { type: 'load', at: T0 + 50, readable: true })).toEqual({
      kind: 'blocked',
      url: URL_OK,
      reason: 'refused',
    });
  });

  it('shows the fallback on a frame error', () => {
    expect(linkPanelReducer(loading(), { type: 'error', at: T0 + 50 })).toEqual({
      kind: 'blocked',
      url: URL_OK,
      reason: 'error',
    });
  });

  it('times out exactly 10 s after opening', () => {
    const state = loading();
    expect(LINK_LOAD_TIMEOUT_MS).toBe(10_000);
    expect(linkTimeoutDelay(state, T0)).toBe(10_000);
    expect(linkTimeoutDelay(state, T0 + 4_000)).toBe(6_000);
    expect(linkPanelReducer(state, { type: 'tick', at: T0 + 9_999 })).toBe(state);
    expect(linkPanelReducer(state, { type: 'tick', at: T0 + 10_000 })).toEqual({
      kind: 'blocked',
      url: URL_OK,
      reason: 'timeout',
    });
    // A load at or after the deadline is too late, even before the timer fires.
    expect(linkPanelReducer(state, { type: 'load', at: T0 + 10_000, readable: false })).toEqual({
      kind: 'blocked',
      url: URL_OK,
      reason: 'timeout',
    });
  });

  it('keeps final states: no timeout after loading, no load after the fallback', () => {
    const loaded = linkPanelReducer(loading(), { type: 'load', at: T0 + 10, readable: false });
    expect(linkPanelReducer(loaded, { type: 'tick', at: T0 + 60_000 })).toBe(loaded);
    expect(linkTimeoutDelay(loaded, T0 + 20)).toBeNull();
    const blocked = linkPanelReducer(loading(), { type: 'tick', at: T0 + 10_000 });
    expect(linkPanelReducer(blocked, { type: 'load', at: T0 + 10_001, readable: false })).toBe(
      blocked,
    );
    const unavailable = openLinkPanel('', T0, APP);
    expect(linkPanelReducer(unavailable, { type: 'load', at: T0, readable: false })).toBe(
      unavailable,
    );
  });
});
