import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MediaSnapshot } from '../media/media-controller';
import styles from '../styles.css?raw';
import { MediaControlsView } from './MediaControls';
import { shareControlView, type ShareControlInput } from './share-control-state';

const off = { on: false, latched: false, recovering: false };
const snapshot: MediaSnapshot = {
  availability: 'connected',
  microphone: off,
  camera: off,
  selected: { camera: null, microphone: null, speaker: null },
  devices: { camera: [], microphone: [], speaker: [] },
  peers: [],
  speaking: new Set(),
  roomCallFailed: false,
  sharing: false,
  shareStarting: false,
  shareSupported: true,
  screens: [],
};

describe('MediaControlsView toolbar', () => {
  const html = renderToStaticMarkup(
    <MediaControlsView snapshot={snapshot} onToggle={() => {}} onSelect={() => {}} />,
  );

  it('labels the Devices button visibly and keeps its accessible name', () => {
    expect(html).toContain('aria-label="Devices"');
    expect(html).toMatch(/<span class="media-controls__state">Devices<\/span>/);
  });

  it('keeps the mic and camera toggles that basic mode hides the labels of', () => {
    expect(html.match(/data-kind="(microphone|camera)"/g)).toHaveLength(2);
    expect(html).toContain('role="toolbar"');
  });
});

describe('screen share control', () => {
  const input: ShareControlInput = {
    canShare: true,
    mode: 'full',
    sharing: false,
    starting: false,
    supported: true,
    audience: 0,
  };
  const render = (patch: Partial<ShareControlInput>) =>
    renderToStaticMarkup(
      <MediaControlsView
        snapshot={snapshot}
        onToggle={() => {}}
        onSelect={() => {}}
        share={shareControlView({ ...input, ...patch })}
      />,
    );

  it('renders idle without the dot', () => {
    const html = render({});
    expect(html).toContain('data-share-state="idle"');
    expect(html).toContain('Share screen');
    expect(html).not.toContain('share-control__dot');
  });

  it('renders the wax-red dot and the audience while sharing', () => {
    const html = render({ sharing: true, audience: 2 });
    expect(html).toContain('share-control__dot');
    expect(html).toContain('Sharing, visible to 2');
    expect(html).toContain('aria-pressed="true"');
  });

  it('renders the no-audience message while sharing under DND', () => {
    expect(render({ sharing: true, audience: 0 })).toContain(
      'No one can see your screen right now.',
    );
  });

  it('renders disabled with a message when unsupported', () => {
    const html = render({ supported: false });
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*data-share-state="unsupported"|data-share-state="unsupported"[^>]*disabled=""/,
    );
    expect(html).toContain('This browser cannot share screens.');
  });

  it('is absent for a Guest and in basic mode', () => {
    expect(render({ canShare: false })).not.toContain('share-control');
    expect(render({ mode: 'basic', sharing: true })).not.toContain('share-control');
  });

  it('uses no candle-orange or cyan class or color (Req 52.13)', () => {
    const reserved = /candle|flame-yellow|ember-red|cyan|ghost-glow|spirit-teal/;
    for (const html of [render({}), render({ sharing: true, audience: 1 })]) {
      expect(html).not.toMatch(reserved);
    }
    const code = styles.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...code.matchAll(/\.share-control[^{]*\{([^}]*)\}/g)].map((m) => m[1]!);
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).not.toMatch(reserved);
    expect(rules.join('')).toContain('var(--hm-wax-red)');
    expect(rules.join('')).toContain('var(--hm-bone)');
  });
});
