/**
 * A Single app menu item in the released viewer opens its target. The viewer load snake_cases the
 * app payload, which used to rename `linkedApps` and leave the store's map empty, so the item went
 * to /applications/undefined.
 *
 * Real normalization, real store and real navigation; only window.open is spied on.
 */
import useStore from '@/AppBuilder/_stores/store';
import { isLinkedAppValid } from '@/AppBuilder/_stores/utils';
import { normalizeLoadedApp } from '@/AppBuilder/_hooks/useAppData';

const TARGET = '5ef1d9b0-b79e-4d94-902b-ddb25466ca21';
const UNRELEASED = '7a0c2f4e-1111-4222-8333-944455556666';
const HOME = { id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} };

// The shape the app-by-slug, app and version endpoints return.
const response = (linkedApps) => ({
  id: 'app-1',
  name: 'Portal',
  editing_version: { id: 'v-1', homePageId: 'home-1' },
  pages: [HOME],
  events: [],
  ...(linkedApps === undefined ? {} : { linkedApps }),
});
const LINKED = {
  [TARGET]: { slug: 'reports', currentVersionId: 'rel-1' },
  [UNRELEASED]: { slug: 'drafts', currentVersionId: null },
};
const pinned = (target) => ({
  id: 'nav-app-1',
  name: 'Pinned Reports',
  type: 'app',
  targetCorelationId: target,
  openIn: 'new_tab',
});

let open;
let publicConfig;
beforeEach(() => {
  publicConfig = window.public_config;
  window.public_config = { TOOLJET_HOST: 'http://localhost:8082' };
  open = jest.spyOn(window, 'open').mockImplementation(() => null);
});

afterEach(() => {
  open.mockRestore();
  window.public_config = publicConfig;
});

// What useAppData does with the response, then a click on the item in the given mode.
function loadAndFollow(raw, { isPreviewForVersion, mode, target = TARGET }) {
  const s = useStore.getState();
  s.initializeDependencySlice('canvas');
  s.setPages([HOME], 'canvas');
  s.setCurrentPageId('home-1', 'canvas');
  s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  s.setCurrentMode(mode, 'canvas');
  s.setLinkedApps(normalizeLoadedApp(raw, isPreviewForVersion).linkedApps, 'canvas');
  return useStore.getState().switchPageWrapper(pinned(target), 'home-1', 'canvas');
}

describe.each([
  // The released viewer and an explicit-version preview take the same snake_cased path.
  ['released viewer / version preview', { isPreviewForVersion: true, mode: 'view' }],
  ['editor', { isPreviewForVersion: false, mode: 'edit' }],
])('%s load', (_label, load) => {
  test('keeps the target slug and released version in camelCase', () => {
    const { linkedApps } = normalizeLoadedApp(response(LINKED), load.isPreviewForVersion);

    expect(linkedApps[TARGET]).toEqual({ slug: 'reports', currentVersionId: 'rel-1' });
    expect(isLinkedAppValid(TARGET, linkedApps)).toEqual({ isValid: true, errorMessage: null });
  });

  test('a Single app item opens its target', () => {
    expect(loadAndFollow(response(LINKED), load)).toBe(true);

    expect(open).toHaveBeenCalledWith('http://localhost:8082/applications/reports', '_blank');
  });
});

test('the rest of the viewer payload is still snake_cased', () => {
  const { appData } = normalizeLoadedApp(response(LINKED), true);

  expect(appData.editing_version.home_page_id).toBe('home-1');
});

test('a response without linkedApps installs an empty map', () => {
  expect(normalizeLoadedApp(response(undefined), true).linkedApps).toEqual({});
});

test('a target without a released version is still reported invalid', () => {
  const { linkedApps } = normalizeLoadedApp(response(LINKED), true);

  expect(isLinkedAppValid(UNRELEASED, linkedApps)).toEqual({
    isValid: false,
    errorMessage: 'Check if the linked app has a released version.',
  });
});

test('the editor still refuses a missing target instead of navigating', () => {
  expect(loadAndFollow(response({}), { isPreviewForVersion: false, mode: 'edit' })).toBe(false);

  expect(open).not.toHaveBeenCalled();
});
