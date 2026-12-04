import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { WorldTop } from './WorldTop';

describe('WorldTop (Req 58.4, 58.5)', () => {
  it('stacks the Portrait_Bar, then the letters, then notices', () => {
    const html = renderToStaticMarkup(
      <WorldTop
        portraits={<div className="portrait-bar" />}
        letters={<ul className="notice-letters" />}
        notices={<div className="room-call-error" />}
      />,
    );
    expect(html.startsWith('<div class="world-top">')).toBe(true);
    const bar = html.indexOf('portrait-bar');
    const letters = html.indexOf('notice-letters');
    expect(bar).toBeGreaterThan(0);
    expect(letters).toBeGreaterThan(bar);
    expect(html.indexOf('room-call-error')).toBeGreaterThan(letters);
  });

  it('puts the room banner last, so nothing above it moves (Req 58.8)', () => {
    const html = renderToStaticMarkup(
      <WorldTop
        portraits={<div className="portrait-bar" />}
        letters={<ul className="notice-letters" />}
        notices={null}
        banner={<div className="area-banner" />}
      />,
    );
    expect(html.indexOf('area-banner')).toBeGreaterThan(html.indexOf('notice-letters'));
  });

  it('lays the letters out in the stack and lets them take taps', () => {
    const rule = /\.world-top \.notice-letters \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/position: static/);
    expect(rule).toMatch(/pointer-events: auto/);
    const column = /\.world-top \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(column).toMatch(/flex-direction: column/);
  });

  it('draws 96 px frames with an 84x63 picture on touch-only devices', () => {
    const block = styles.slice(styles.indexOf("html[data-touch-only='true'] .portrait-frame"));
    expect(block).toMatch(/\.portrait-frame:not\(\.portrait-frame--enlarged\) \{\s*width: 96px;/);
    expect(block).toMatch(/\.portrait-frame__picture \{\s*width: 84px;\s*height: 63px;/);
  });
});
