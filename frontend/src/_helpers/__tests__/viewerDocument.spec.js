/**
 * A client-side navigation into or out of an app's viewer page reloads, so the server decides whether that page is
 * sandboxed (src/_helpers/viewerDocument.ts).
 */
const loadFor = (path) => {
  window.history.replaceState({}, '', path);
  let helpers;
  jest.isolateModules(() => {
    helpers = require('@/_helpers/viewerDocument');
  });
  return helpers;
};

describe('viewerDocument', () => {
  afterEach(() => window.history.replaceState({}, '', '/'));

  it('should keep a page switch inside the app it was served for', () => {
    const { needsOwnDocument } = loadFor('/applications/my-app');
    expect(needsOwnDocument('/applications/my-app/page-2')).toBe(false);
  });

  it('should reload when the dashboard navigates to an app', () => {
    const { needsOwnDocument } = loadFor('/acme/apps');
    expect(needsOwnDocument('/applications/someone-elses-app')).toBe(true);
  });

  it('should reload when an app navigates to another app', () => {
    const { needsOwnDocument } = loadFor('/applications/my-app');
    expect(needsOwnDocument('/applications/other-app')).toBe(true);
  });

  it('should reload when an app sign-in page continues to its app', () => {
    const { needsOwnDocument } = loadFor('/applications/my-app/login');
    expect(needsOwnDocument('/applications/my-app')).toBe(true);
  });

  it('should reload when an app navigates to the dashboard', () => {
    const { needsOwnDocument } = loadFor('/applications/my-app');
    expect(needsOwnDocument('/acme/apps')).toBe(true);
  });

  it('should not reload between pages that are not apps', () => {
    const { needsOwnDocument } = loadFor('/acme/apps');
    expect(needsOwnDocument('/acme/settings')).toBe(false);
  });
});
