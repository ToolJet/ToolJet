/**
 * What kind of page a path is (pageKinds.ts), read the way React Router reads paths. The server makes the same calls
 * (server/src/helpers/viewer-isolation.helper.ts), so the two must agree.
 */
import { isAppCodePage, isSettingsPage, isTopLevelDocument } from '@/_helpers/pageKinds';

describe('isAppCodePage', () => {
  it('[PAGEKIND-001] counts every page where app code runs, and nothing else', () => {
    for (const path of [
      '/applications/crm',
      '/embed-apps/a1',
      '/acme/apps/crm',
      '/acme/workflows/w1',
      '/acme/modules/m1',
    ]) {
      expect([path, isAppCodePage(path)]).toEqual([path, true]);
    }
    for (const path of ['/', '/acme', '/acme/workspace-settings/users', '/settings/all-users', '/acme/data-sources']) {
      expect([path, isAppCodePage(path)]).toEqual([path, false]);
    }
  });

  it('[PAGEKIND-002] reads the path as the router does: any letter case, decoded', () => {
    expect(isAppCodePage('/acme/APPS/crm')).toBe(true);
    expect(isAppCodePage('/acme/%61pps/crm')).toBe(true);
    expect(isAppCodePage('/Applications/crm')).toBe(true);
  });

  it('[PAGEKIND-003] reads the path below a sub-path install', () => {
    window.public_config = { SUB_PATH: '/tooljet/' };
    try {
      expect(isAppCodePage('/TOOLJET/acme/apps/crm')).toBe(true);
      expect(isAppCodePage('/tooljet/acme/workspace-settings')).toBe(false);
    } finally {
      delete window.public_config;
    }
  });
});

describe('isSettingsPage', () => {
  it('[PAGEKIND-004] reads the path as the router does: any letter case, decoded', () => {
    expect(isSettingsPage('/acme/Workspace-Settings/users')).toBe(true);
    expect(isSettingsPage('/acme/%64ata-sources')).toBe(true);
    expect(isSettingsPage('/acme/APPS/settings')).toBe(false);
    expect(isSettingsPage('/acme/%61pps/settings')).toBe(false);
  });
});

describe('isTopLevelDocument', () => {
  it("[PAGEKIND-005] tells a tab's own page from a page shown inside another page", () => {
    expect(isTopLevelDocument()).toBe(true);
    const top = jest.spyOn(window, 'top', 'get').mockReturnValue({});
    try {
      expect(isTopLevelDocument()).toBe(false);
    } finally {
      top.mockRestore();
    }
  });
});
