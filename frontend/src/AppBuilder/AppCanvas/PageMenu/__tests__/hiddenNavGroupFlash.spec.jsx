/**
 * A nav group hidden by a condition must keep its pages out of the page menu from the very first paint. The menu used
 * to start from the raw, flat page list and only swap in the filtered, grouped list one animation frame later, so on
 * every mount (full load, and each page switch, which remounts the layout) the hidden group's pages flashed as plain
 * items. jsdom runs requestAnimationFrame asynchronously, so the DOM right after the render is that first frame.
 */
import React from 'react';
import { within, waitFor } from '@testing-library/react';
import PagesSidebarNavigation from '@/AppBuilder/AppCanvas/PageMenu/PagesSidebarNavigation';
import { AppBuilderTestSession, defineAppBuilderScenario } from '@/test/app-builder';

const scenario = defineAppBuilderScenario({
  id: 'hidden-nav-group-flash',
  name: 'Hidden nav group pages never reach the page menu',
  primarySeam: 'rtl',
  surface: 'authenticated-preview',
  edition: 'ee',
  environment: 'development',
  layout: 'desktop',
  version: 'draft',
  transferPath: 'not-applicable',
  access: 'authenticated',
  capabilities: {
    observers: true,
    media: { matches: false },
    network: [{ url: '*/license/access', json: () => ({ appPagesAddNavGroupEnabled: true }) }],
  },
});

const page = (id, name, extra = {}) => ({ id, name, handle: id, index: 0, components: {}, ...extra });
const PAGES = [
  page('home', 'Home'),
  page('group', 'Secret group', { isPageGroup: true }),
  page('secret', 'Secret page', { pageGroupId: 'group' }),
  page('other', 'Other page'),
];

const renderMenu = async (session) => {
  await session.store.act('updateFeatureAccess');
  await waitFor(() =>
    expect(session.store.read((s) => s.license.featureAccess?.appPagesAddNavGroupEnabled)).toBe(true)
  );
  await session.store.act((state) => {
    state.setPages(PAGES, 'canvas');
    state.setCurrentPageId('home', 'canvas');
    state.setApp({ appId: 'app-1', appName: 'App', homePageId: 'home' }, 'canvas');
    state.setCurrentMode('view', 'canvas');
    state.setPageSettings({ definition: { properties: { position: 'side', style: 'texticon' }, styles: {} } });
    state.setResolvedValueForOthers({ isPagesSidebarHidden: false, pages: { group: { hidden: true } } }, 'canvas');
  });
  return session.render(
    <PagesSidebarNavigation
      isMobileDevice={false}
      currentPageId="home"
      switchDarkMode={() => {}}
      isSidebarPinned
      setIsSidebarPinned={() => {}}
      darkMode={false}
      canvasMaxWidth={1200}
      canvasContentRef={{ current: null }}
    />
  );
};

// The visible menu, not the hidden copy the overflow pass measures widths from.
const menu = () => within(document.querySelector('.pages-wrapper'));

describe('page menu with a nav group hidden by a condition', () => {
  let session;
  beforeEach(() => {
    session = new AppBuilderTestSession({ scenario });
  });

  test('never shows the hidden group’s pages, not even on the first frame', async () => {
    await renderMenu(session);
    // First frame: before the overflow pass (requestAnimationFrame) has run.
    expect(menu().queryByText('Secret page')).not.toBeInTheDocument();
    expect(menu().getByText('Home')).toBeInTheDocument();

    await waitFor(() => expect(menu().getByText('Other page')).toBeInTheDocument());
    expect(menu().queryByText('Secret page')).not.toBeInTheDocument();
    expect(menu().queryByText('Secret group')).not.toBeInTheDocument();
  });
});
