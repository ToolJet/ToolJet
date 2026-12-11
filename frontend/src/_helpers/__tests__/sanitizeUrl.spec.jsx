import React from 'react';
import { render } from '@testing-library/react';
import { sanitizeUrl } from '../sanitizeUrl';
import { LinkRenderer } from '@/AppBuilder/Shared/DataTypes/renderers/LinkRenderer';
import { IFrame } from '@/AppBuilder/Widgets/IFrame';

// sanitizeUrl backs every user-bound href/src/open-webpage target. These cover the helper's own
// scheme allowlist plus the two render-time call sites most at risk of someone dropping the call.
// The Text widget (Markdown) and Chat MarkdownMessage call sites can't be exercised here —
// react-markdown is globally stubbed (__mocks__/reactMarkdown.jsx) and drops rehypePlugins, so the
// raw-HTML path never runs under Jest; those are verified in the browser.

describe('sanitizeUrl', () => {
  it('blocks script-executing schemes', () => {
    expect(sanitizeUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeUrl('  javascript:alert(1)')).toBe('');
    expect(sanitizeUrl('JAVASCRIPT:alert(1)')).toBe('');
    expect(sanitizeUrl('java\tscript:alert(1)')).toBe('');
    expect(sanitizeUrl('data:text/html,<script>1</script>')).toBe('');
    expect(sanitizeUrl('vbscript:msgbox(1)')).toBe('');
  });

  it('passes safe and relative URLs unchanged', () => {
    expect(sanitizeUrl('https://example.com/x?y=1')).toBe('https://example.com/x?y=1');
    expect(sanitizeUrl('http://localhost:8082')).toBe('http://localhost:8082');
    expect(sanitizeUrl('mailto:a@b.com')).toBe('mailto:a@b.com');
    expect(sanitizeUrl('/apps/home')).toBe('/apps/home');
    expect(sanitizeUrl('#section')).toBe('#section');
    expect(sanitizeUrl('page/sub')).toBe('page/sub');
  });

  it('returns empty for non-strings', () => {
    expect(sanitizeUrl(undefined)).toBe('');
    expect(sanitizeUrl(null)).toBe('');
    expect(sanitizeUrl(123)).toBe('');
  });
});

// A Table/KeyValuePair link column bound to a javascript: value must not become the anchor's
// address — a viewer clicking it would run script on the ToolJet origin with their own session.
test('LinkRenderer drops a javascript: href', () => {
  const { container } = render(<LinkRenderer value="javascript:window.__xss=1" displayText="click me" />);
  const anchor = container.querySelector('a');
  expect(anchor).not.toBeNull();
  expect((anchor.getAttribute('href') || '').trim().toLowerCase().startsWith('javascript:')).toBe(false);
});

// An IFrame widget bound to a javascript: URL must render with an empty source, not execute it.
test('IFrame widget drops a javascript: src', () => {
  const { container } = render(
    <IFrame
      width={300}
      height={200}
      properties={{ source: 'javascript:window.__xss=1', loadingState: false, disabledState: false, visibility: true }}
      styles={{ boxShadow: '' }}
      setExposedVariable={() => {}}
      setExposedVariables={() => {}}
    />
  );
  const iframe = container.querySelector('iframe');
  expect(iframe).not.toBeNull();
  expect((iframe.getAttribute('src') || '').trim().toLowerCase().startsWith('javascript:')).toBe(false);
});
