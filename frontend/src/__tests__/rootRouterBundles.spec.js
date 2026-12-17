import { bundleForPath } from '../RootRouter';

describe('bundleForPath', () => {
  test.each([
    ['/mcp/consent', null],
    ['/applications/my-app', 'viewer'],
    ['/applications/my-app/versions/1/environments/2', 'viewer'],
    ['/embed-apps/my-app', 'viewer'],
    ['/my-workspace', 'main'],
    ['/my-workspace/database', 'main'],
    ['/login', 'main'],
    ['/', 'main'],
  ])('%s -> %s', (path, bundle) => {
    expect(bundleForPath(path)).toBe(bundle);
  });
});
