import { editorOrViewerFromPath } from '../editorOrViewerFromPath';

// App.jsx skips the platform dark theme on main-wrapper for these paths, since the editor and viewer theme themselves.
describe('editorOrViewerFromPath', () => {
  it.each([
    ['/ws-1/apps/my-app', 'editor'],
    ['/ws-1/apps/my-app/home', 'editor'],
    ['/applications/my-app', 'viewer'],
    ['/embed-apps/my-app', 'viewer'],
    ['/ws-1', ''],
    ['/ws-1/usage-analytics', ''],
  ])('classifies %s as %p', (pathname, expected) => {
    expect(editorOrViewerFromPath(pathname)).toBe(expected);
  });

  // BUG-16: the app Analytics page contains "/apps/" but is a platform page, so it must follow dark mode.
  it('does not treat the app Analytics page as the editor', () => {
    expect(editorOrViewerFromPath('/ws-1/usage-analytics/apps/3f2b8c1e-0000-4000-8000-000000000000')).toBe('');
  });
});
