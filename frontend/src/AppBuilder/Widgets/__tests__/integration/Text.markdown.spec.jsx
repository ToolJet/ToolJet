import { waitFor } from '@testing-library/react';
import { createWidgetHarness, binding } from '@/AppBuilder/Widgets/__tests__/integration/widgetHarness';

// Runs under jest.markdown.config.js: the real react-markdown + remark-gfm + rehype-raw pipeline, so this
// proves the Text widget's Markdown mode applies the active-content filter after raw HTML is parsed.
const ID = 'txt1';
const NAME = 'text1';
const widget = createWidgetHarness({ componentType: 'Text', handle: NAME, id: ID });
const root = () => document.querySelector(`[data-cy="draggable-widget-${NAME}"] .text-widget`);

const MARKDOWN = [
  '<a href="https://tooljet.com" style="color: red">docs</a>',
  '',
  '| a | b |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  '<iframe srcdoc="<script>parent.x=1</script>"></iframe>',
  '<svg><a><set attributeName="href" to="javascript:alert(1)"/><text y="20">Open</text></a></svg>',
].join('\n');

describe('Text widget Markdown mode (real Markdown pipeline)', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);

  test('[Text-SEC-004] Markdown raw HTML loses active content while styled links and GFM tables render', async () => {
    // Break this catches: the Markdown arm omitting the filter, or running it before rehype-raw parses raw HTML.
    widget.render({ properties: { textFormat: binding('markdown'), text: binding(MARKDOWN) } });

    await waitFor(() => expect(root().querySelector('table td')).toHaveTextContent('1'));
    const link = root().querySelector('a[href="https://tooljet.com"]');
    expect(link).toHaveTextContent('docs');
    expect(link.getAttribute('style')).toContain('red');

    expect(root().querySelector('iframe')).toBeNull();
    expect(root().querySelector('set')).toBeNull();
    expect(root().innerHTML).not.toContain('javascript:');
  });
});
