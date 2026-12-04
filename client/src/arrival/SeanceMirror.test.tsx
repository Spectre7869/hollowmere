import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { initialMirrorState } from './mirror-state';
import { MIRROR_STEP, SeanceMirrorView } from './SeanceMirror';

const noop = () => undefined;

describe('Seance_Mirror card footer (Req 62.4)', () => {
  it('keeps Join in a footer after the scrolling body, with the step label', () => {
    const html = renderToStaticMarkup(
      <SeanceMirrorView
        displayName="Ada"
        state={initialMirrorState}
        preview={null}
        tonePlaying={false}
        toneSupported
        subscribeLevel={() => noop}
        getLevel={() => 0}
        onSelect={noop}
        onToggle={noop}
        onTestTone={noop}
        onJoin={noop}
      />,
    );
    const body = html.indexOf('class="mirror arrival-card__body"');
    const footer = html.indexOf('class="arrival-card__footer"');
    expect(body).toBeGreaterThan(0);
    expect(footer).toBeGreaterThan(body);
    expect(html.slice(footer)).toMatch(/class="wax-seal-button"[\s\S]*<span>Join<\/span>/);
    expect(MIRROR_STEP).toBe('2 of 2');
    expect(html).toContain(`<span class="panel-header__step">${MIRROR_STEP}</span>`);
  });
});
