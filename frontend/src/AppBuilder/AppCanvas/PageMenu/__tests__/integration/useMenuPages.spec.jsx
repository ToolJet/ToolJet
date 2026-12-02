/**
 * useMenuPages feeds the desktop and mobile page menus. Component values (a keystroke in a text
 * input) matter to it only when an "All apps" item has to evaluate its hide expression per app,
 * so an app without one must not re-render its menu on every value change.
 */
import { act, renderHook } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { useMenuPages } from '../../useMenuPages';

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
