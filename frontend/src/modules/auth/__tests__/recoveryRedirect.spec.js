import { recoveryRedirect, recoverySlug } from '../recoveryRedirect';

describe('Password recovery links', () => {
  it('keeps the app, page and query through password recovery', () => {
    const path = '/applications/sales-1/today?filter=hello%20world#open';
    expect(recoveryRedirect(path)).toBe(path);
  });

  it.each([
    'https://outside.example',
    '//outside.example',
    '/applications/../settings',
    '/applications/%2e%2e/settings',
    '/applications/',
    '/applications/test\\path',
    '/applications/a%2Fb',
    '/login',
    null,
  ])('drops unsupported return destinations (%s)', (path) => {
    expect(recoveryRedirect(path)).toBeNull();
    expect(recoveryRedirect(path, 'my-app')).toBe('/applications/my-app');
  });

  it('does not insert an untrusted parameter into a login path', () => {
    expect(recoverySlug('../example')).toBeNull();
    expect(recoveryRedirect(null, 'bad/path')).toBeNull();
    expect(recoverySlug('workspace_1')).toBe('workspace_1');
  });
});
