import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StatusSelectorView } from './StatusSelector';

describe('StatusSelectorView (Req 21.1, 21.4, 21.5)', () => {
  it('shows only the current Status on the closed button', () => {
    const html = renderToStaticMarkup(<StatusSelectorView status="busy" onSelect={() => {}} />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('In a trance');
    expect(html).not.toContain('role="menu"');
  });

  it('lists exactly 4 options and marks the current one when open', () => {
    const html = renderToStaticMarkup(
      <StatusSelectorView status="away" onSelect={() => {}} defaultOpen />,
    );
    expect(html.match(/role="menuitemradio"/g)).toHaveLength(4);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true"[^>]*data-status="away"/);
    for (const label of ['Available', 'In a trance', 'Wandering the halls', 'Sealed in a coffin']) {
      expect(html).toContain(label);
    }
  });
});
