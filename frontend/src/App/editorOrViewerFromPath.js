// 'editor' / 'viewer' when the path is the App Builder or a released app; those set their own theme.
export const editorOrViewerFromPath = (pathname) => {
  // Only the editor route /:workspaceId/apps/:slug — /:workspaceId/usage-analytics/apps/:appId is a platform page.
  if (/^\/[^/]+\/apps(\/|$)/.test(pathname)) return 'editor';
  if (pathname.includes('/applications/') || pathname.includes('/embed-apps/')) return 'viewer';
  return '';
};
