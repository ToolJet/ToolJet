/**
 * useMenuPages feeds the desktop and mobile page menus. Component values (a keystroke in a text
 * input) matter to it only when an "All apps" item has to evaluate its hide expression per app,
 * so an app without one must not re-render its menu on every value change.
 */
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { act, renderHook, waitFor } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { authenticationService } from '@/_services';
import { useMenuPages } from '../../useMenuPages';
import { resetMenuAppsRequest } from '../../menuAppsRequest';

const HOME = { id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} };
const ALL_APPS = { id: 'nav-all', name: 'Apps', type: 'all_apps', hidden: false, components: {} };

function seedApp(pages) {
  const s = useStore.getState();
  act(() => {
    s.initializeDependencySlice('canvas');
    s.setPages(pages, 'canvas');
    s.setCurrentPageId('home-1', 'canvas');
    s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  });
}

const renderMenuPages = () => {
  let renders = 0;
  const view = renderHook(() => {
    renders += 1;
    return useMenuPages('canvas');
  });
  return { ...view, renders: () => renders };
};

const typeIntoInput = (value) => act(() => useStore.getState().setExposedValue('text-1', 'value', value, 'canvas'));

test('an app with no All apps item does not re-render its menu when a component value changes', () => {
  seedApp([HOME]);
  const { result, renders, unmount } = renderMenuPages();
  const before = renders();

  typeIntoInput('a');
  typeIntoInput('ab');

  expect(renders()).toBe(before);
  expect(result.current.map((page) => page.id)).toEqual(['home-1']);
  unmount();
});

test('an app with an All apps item still follows component values, which its hide expression may read', () => {
  seedApp([HOME, ALL_APPS]);
  const { renders, unmount } = renderMenuPages();
  const before = renders();

  typeIntoInput('a');

  expect(renders()).toBeGreaterThan(before);
  unmount();
});

// Where the list comes from: the editor asks for the signed-in user's list; the app's own link
// asks by the app's slug, so a visitor who is not signed in still gets its public apps.
describe('the All apps list', () => {
  let asked;
  const PUBLIC_APP = { id: 'pub', name: 'Public', slug: 'pub', folder: null };
  beforeEach(() => {
    resetMenuAppsRequest();
    asked = [];
    server.use(
      http.get('http://localhost:3000/api/apps/menu-apps', () => {
        asked.push('menu-apps');
        return HttpResponse.json({ apps: [PUBLIC_APP] });
      }),
      http.get('http://localhost:3000/api/apps/menu-apps/:slug', ({ params }) => {
        asked.push(`menu-apps/${params.slug}`);
        return HttpResponse.json({ apps: [PUBLIC_APP] });
      })
    );
  });
  afterEach(() => jest.restoreAllMocks());

  const signedIn = (value) =>
    jest
      .spyOn(authenticationService, 'currentSessionValue', 'get')
      .mockReturnValue(value ? { current_user: { id: 'user-1' } } : {});
  const inMode = (mode) => act(() => useStore.getState().setCurrentMode(mode, 'canvas'));

  test('a visitor who is not signed in gets the public apps of the app they opened', async () => {
    signedIn(false);
    seedApp([HOME, ALL_APPS]);
    inMode('view');
    const { result, unmount } = renderMenuPages();

    await waitFor(() => expect(result.current.some((page) => page.name === 'Public')).toBe(true));
    expect(asked).toEqual(['menu-apps/portal']);
    unmount();
  });

  test('an anonymous viewer without an app ID excludes its host by slug', async () => {
    signedIn(false);
    seedApp([HOME, ALL_APPS]);
    act(() => useStore.getState().setApp({ appName: 'Portal', slug: 'portal' }, 'canvas'));
    inMode('view');
    server.use(
      http.get('http://localhost:3000/api/apps/menu-apps/portal', () =>
        HttpResponse.json({ apps: [{ id: 'app-1', name: 'Portal', slug: 'portal', folder: null }, PUBLIC_APP] })
      )
    );
    const { result, unmount } = renderMenuPages();

    await waitFor(() => expect(result.current.some((page) => page.name === 'Public')).toBe(true));
    expect(result.current.map((page) => page.name)).toEqual(['Home', 'Public']);
    unmount();
  });

  test('the editor asks for the signed-in user list', async () => {
    signedIn(true);
    seedApp([HOME, ALL_APPS]);
    inMode('edit');
    const { result, unmount } = renderMenuPages();

    await waitFor(() => expect(result.current.some((page) => page.name === 'Public')).toBe(true));
    expect(asked).toEqual(['menu-apps']);
    unmount();
  });
});

describe('a Dynamic nav items item', () => {
  const dynamicItem = (items) => ({ id: 'nav-dyn', name: 'Regions', type: 'dynamic', items, components: {} });
  const setVariable = (key, value) => act(() => useStore.getState().setVariable(key, value, 'canvas'));

  test('expands into its entries and follows the values its expression reads', () => {
    seedApp([HOME, dynamicItem('{{variables.regions}}')]);
    const { result, unmount } = renderMenuPages();

    setVariable('regions', [{ type: 'url', label: 'North', url: 'north.com' }]);
    expect(result.current.map((page) => page.name)).toEqual(['Home', 'North']);

    setVariable('regions', [
      { type: 'url', label: 'North', url: 'north.com' },
      { type: 'default', label: 'South', pageHandle: 'home' },
    ]);
    expect(result.current.map((page) => page.name)).toEqual(['Home', 'North', 'South']);
    unmount();
  });

  test('an app entry links to an app from the menu-apps list once it loads', async () => {
    resetMenuAppsRequest();
    server.use(
      http.get('http://localhost:3000/api/apps/menu-apps', () =>
        HttpResponse.json({ apps: [{ id: 'crm-1', name: 'CRM', slug: 'crm', folder: null }] })
      )
    );
    act(() => useStore.getState().setCurrentMode('edit', 'canvas'));
    seedApp([HOME, dynamicItem(JSON.stringify([{ type: 'app', label: 'Customers', appSlug: 'crm' }]))]);
    const { result, unmount } = renderMenuPages();

    await waitFor(() => expect(result.current.map((page) => page.name)).toEqual(['Home', 'Customers']));
    expect(result.current[1]).toMatchObject({ type: 'app', targetSlug: 'crm', openIn: 'new_tab' });
    unmount();
  });

  test('leaves out the entries hidden on the device the menu is for', () => {
    seedApp([
      HOME,
      dynamicItem(JSON.stringify([{ type: 'url', label: 'Desktop only', url: 'd.com', showOnMobile: false }])),
    ]);

    const desktop = renderHook(() => useMenuPages('canvas', { isMobile: false }));
    const mobile = renderHook(() => useMenuPages('canvas', { isMobile: true }));

    expect(desktop.result.current.map((page) => page.name)).toEqual(['Home', 'Desktop only']);
    expect(mobile.result.current.map((page) => page.name)).toEqual(['Home']);
    desktop.unmount();
    mobile.unmount();
  });
});
