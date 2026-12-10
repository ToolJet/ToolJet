/**
 * With the page menu at the side, a long app title was cut to one line with an ellipsis ("test-navigationadsfkjha..."),
 * losing everything past about 30 characters: the header was a fixed 80px and the title nowrap. It now wraps onto more
 * lines and the header grows with it. The top bar keeps the title to one line, as before. jsdom has no layout: the
 * rules that make it are checked here, and the drawn result in a browser (see the report).
 */
import fs from 'fs';
import path from 'path';

const scss = fs.readFileSync(path.join(__dirname, '../../../../_styles/pages-sidebar.scss'), 'utf8');
const block = (text, selector) => {
  const start = text.indexOf(`${selector} {`);
  let depth = 0;
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return '';
};
// A block's own declarations, without its nested blocks.
const own = (text) => {
  let inner = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'));
  while (/[^{};]*\{[^{}]*\}/.test(inner)) inner = inner.replace(/[^{};]*\{[^{}]*\}/g, '');
  return inner;
};

describe('the app title in the page menu', () => {
  const side = block(scss, '#sidebar-page-navigation');
  const sideName = block(side, '.app-name');

  it('wraps at the side, and the header grows with it', () => {
    const text = own(block(sideName, '.app-text'));
    expect(text).toMatch(/white-space: normal;/);
    expect(text).toMatch(/overflow-wrap: anywhere;/);
    expect(text).not.toMatch(/text-overflow: ellipsis/);
    expect(own(sideName)).toMatch(/min-height: 80px;/);
    expect(own(sideName)).not.toMatch(/(^|[^-])height: 80px;/);
  });

  // Expanding the side menu animates its width from the icon rail (~54px). Laid out at that width, the title wrapped
  // one letter per line and the header jumped (91px, 45px, 22px tall), pushing the page list. The header now keeps the
  // open menu's width while it animates and the sidebar header clips it, so the title and logo lay out as in the open
  // menu (wrapping beside the logo as before) and are revealed, not re-wrapped.
  it('keeps the open width while the side menu animates, clipped by the sidebar header', () => {
    expect(own(sideName)).toMatch(/min-width: var\(--sidebar-width, 256px\);/);
    expect(own(block(side, '[data-sidebar="header"]'))).toMatch(/overflow: hidden;/);
    // The title itself sizes as before.
    expect(own(block(sideName, '.app-text'))).toMatch(/max-width: 260px;/);
    // Collapsed, the header is the icon rail's width again (as before); it then holds only the logo, which fits.
    expect(own(block(block(side, '&.icon-only'), '.app-name'))).toMatch(/min-width: 0;/);
  });

  // The icon rail puts the logo 5px further left (11px from the edge, centred in the 54px rail). Changing the padding
  // for that also changed the title's width mid-animation, so a long title re-wrapped. The padding stays 16px; the
  // logo moves with a transform, which changes no one's width.
  it('moves the logo into the icon rail with a transform, not padding', () => {
    const rail = block(block(side, '&.icon-only'), '.app-name');
    expect(own(rail)).toMatch(/padding: 24px 16px;/);
    const railLogo = own(block(rail, '> :first-child:not(.app-text)'));
    expect(railLogo).toMatch(/transform: translateX\(-5px\);/);
    expect(railLogo).toMatch(/width: 32px;/);
    expect(own(block(sideName, '> :first-child:not(.app-text)'))).toMatch(/transition: transform 200ms linear;/);
    expect(own(sideName)).not.toMatch(/transition: padding/);
  });

  it('keeps to one line in the top bar', () => {
    const top = block(side, '&.position-top');
    const text = own(block(block(top, '.app-name'), '.app-text'));
    expect(text).toMatch(/white-space: nowrap;/);
    expect(text).toMatch(/text-overflow: ellipsis;/);
    // The side menu's open width doesn't apply to the top bar.
    expect(own(block(top, '.app-name'))).toMatch(/min-width: 0;/);
  });
});
