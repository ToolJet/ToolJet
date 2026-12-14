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

  // The router ignores case and decodes the link, so these open the app too.
  it.each([['/Applications/someone-elses-app'], ['/%61pplications/someone-elses-app']])(
    'should reload when the dashboard navigates to %s',
    (path) => {
      const { needsOwnDocument } = loadFor('/acme/apps');
      expect(needsOwnDocument(path)).toBe(true);
    }
  );

  it('should reload when a page that only mentions an app in its path navigates to that app', () => {
    // The router sends /acme/applications/x to the dashboard, and the server serves it without a sandbox.
    const { needsOwnDocument } = loadFor('/acme/applications/my-app');
    expect(needsOwnDocument('/applications/my-app')).toBe(true);
  });

  describe('under a sub path', () => {
    beforeEach(() => (window.public_config = { SUB_PATH: '/tooljet/' }));
    afterEach(() => delete window.public_config);

    it('should find the app after the sub path, in any letter case', () => {
      const { needsOwnDocument } = loadFor('/tooljet/acme/apps');
      expect(needsOwnDocument('/TOOLJET/Applications/someone-elses-app')).toBe(true);
    });

    it('should keep a page switch inside the app it was served for', () => {
      const { needsOwnDocument } = loadFor('/tooljet/applications/my-app');
      expect(needsOwnDocument('/tooljet/applications/my-app/page-2')).toBe(false);
    });
  });
});
