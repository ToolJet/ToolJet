import { isActiveContentUrl, safeHref, safeFrameSrc } from '@/AppBuilder/_helpers/safeUrl';

describe('isActiveContentUrl', () => {
  test.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    '  javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    '\u0000javascript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    'DATA:text/html;base64,PHNjcmlwdD4=',
    ['javascript:alert(1)'],
    [[' javascript:alert(1)']],
  ])('[SAFE-URL-001] %j is an active-content URL', (url) => {
    // Break this catches: a scheme check that is case-sensitive or misreads browser-ignored
    // whitespace/control characters.
    expect(isActiveContentUrl(url)).toBe(true);
  });

  test.each([
    'https://tooljet.com',
    'http://localhost:3000/x?a=javascript:1',
    '/applications/my-app',
    'relative/path',
    '#section',
    '?q=1',
    'mailto:dev@example.com',
    'tel:+15551234',
    'slack://open',
    'ms-teams:/l/chat',
    '',
    undefined,
    null,
    42,
  ])('[SAFE-URL-002] %j is not an active-content URL', (url) => {
    // Break this catches: an over-broad blocklist that breaks saved apps linking to
    // relative paths, mail/phone links or custom app schemes.
    expect(isActiveContentUrl(url)).toBe(false);
  });
});

describe('safeHref', () => {
  test('[SAFE-URL-003] passes safe URLs through unchanged and drops active-content ones', () => {
    expect(safeHref('https://tooljet.com/a?b=c')).toBe('https://tooljet.com/a?b=c');
    expect(safeHref('/relative')).toBe('/relative');
    expect(safeHref('javascript:alert(1)')).toBeUndefined();
    expect(safeHref('data:text/html,x')).toBeUndefined();
    // React and window.open stringify what they get, so an array from query data is checked as that string.
    expect(safeHref(['javascript:alert(1)'])).toBeUndefined();
    expect(safeHref(['https://tooljet.com'])).toEqual(['https://tooljet.com']);
  });
});

describe('safeFrameSrc', () => {
  test('[SAFE-URL-004] script schemes become about:blank, everything else is kept', () => {
    expect(safeFrameSrc('https://tooljet.com')).toBe('https://tooljet.com');
    expect(safeFrameSrc('javascript:alert(1)')).toBe('about:blank');
    expect(safeFrameSrc(' VBScript:x')).toBe('about:blank');
    // A data: document in a frame gets an opaque origin, so it stays allowed.
    expect(safeFrameSrc('data:text/html,<p>hi</p>')).toBe('data:text/html,<p>hi</p>');
    expect(safeFrameSrc(undefined)).toBeUndefined();
  });
});
