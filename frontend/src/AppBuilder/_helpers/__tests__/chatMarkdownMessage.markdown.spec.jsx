import React from 'react';
import { render } from '@testing-library/react';
import { MarkdownMessage } from '@/AppBuilder/Widgets/Chat/components/MarkdownMessage';

// Runs under jest.markdown.config.js: the real react-markdown + remark-gfm + rehype-raw pipeline, so this
// proves the Chat message actually applies the active-content filter after raw HTML is parsed.
const MESSAGE = [
  '<a href="https://tooljet.com" style="color: red">docs</a>',
  '',
  '| a | b |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  '<iframe srcdoc="<script>parent.x=1</script>"></iframe>',
  '<svg><a><set attributeName="href" to="javascript:alert(1)"/><text y="20">Open</text></a></svg>',
].join('\n');

describe('Chat MarkdownMessage (real Markdown pipeline)', () => {
  test('[CHAT-MD-001] raw HTML loses active content while styled links and GFM tables render', () => {
    // Break this catches: the message omitting the filter, or running it before rehype-raw parses raw HTML.
    const { container } = render(<MarkdownMessage content={MESSAGE} />);

    const link = container.querySelector('a[href="https://tooljet.com"]');
    expect(link).toHaveTextContent('docs');
    expect(link.getAttribute('style')).toContain('red');
    expect(container.querySelector('table td')).toHaveTextContent('1');

    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('set')).toBeNull();
    expect(container.innerHTML).not.toContain('javascript:');
  });
});
