import React from 'react';
import { render } from '@testing-library/react';
import { LinkRenderer } from '../LinkRenderer';

// A link cell must not emit a javascript:/data: href.
describe('LinkRenderer href sanitization', () => {
  const hrefOf = (value) =>
    render(<LinkRenderer value={value} displayText="go" />)
      .container.querySelector('a')
      .getAttribute('href');

  it('keeps a safe https url', () => {
    expect(hrefOf('https://tooljet.com')).toBe('https://tooljet.com');
  });

  it('drops a javascript: scheme (no href rendered)', () => {
    expect(hrefOf('javascript:alert(1)')).toBeNull();
  });

  it('drops a data: scheme', () => {
    expect(hrefOf('data:text/html,<script>alert(1)</script>')).toBeNull();
  });

  it('passes a relative path through', () => {
    expect(hrefOf('/apps/home')).toBe('/apps/home');
  });
});
