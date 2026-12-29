/**
 * A nav group hidden by a condition must keep its pages out of the page menu from the very first paint. The menu used
 * to start from the raw, flat page list and only swap in the filtered, grouped list one animation frame later, so on
 * every mount (full load, and each page switch, which remounts the layout) the hidden group's pages flashed as plain
 * items. jsdom runs requestAnimationFrame asynchronously, so the DOM right after the render is that first frame.
 *
 * On a full load the licence arrives after the menu mounts. Until then the menu could not tell a nav group from a page
 * (grouping is licensed), so the hidden group's pages showed as plain items for a few frames (longer on slow machines).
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
    network: [
      {
        url: '*/license/access',
        json: async () => {
          await licenceArrives;
          return { appPagesAddNavGroupEnabled: true };
        },
      },
    ],
  },
});

// The licence response waits for this; a test that holds it back renders the menu before the licence is known.
let licenceArrives = Promise.resolve();

const page = (id, name, extra = {}) => ({ id, name, handle: id, index: 0, components: {}, ...extra });
const PAGES = [
  page('home', 'Home'),
  page('group', 'Secret group', { isPageGroup: true }),
  page('secret', 'Secret page', { pageGroupId: 'group' }),
  page('other', 'Other page'),
];

const menuProps = {
  isMobileDevice: false,
  currentPageId: 'home',
  switchDarkMode: () => {},
  setIsSidebarPinned: () => {},
  darkMode: false,
  canvasMaxWidth: 1200,
  canvasContentRef: { current: null },
};

const renderMenu = async (session, { awaitLicence = true } = {}) => {
  // updateFeatureAccess settles only when the licence response does, so a test holding the licence back starts the
  // request without waiting for it.
  if (awaitLicence) await session.store.act('updateFeatureAccess');
  else await session.store.act((state) => void state.updateFeatureAccess());
  if (awaitLicence) {
    await waitFor(() =>
      expect(session.store.read((s) => s.license.featureAccess?.appPagesAddNavGroupEnabled)).toBe(true)
    );
  }
  await session.store.act((state) => {
    state.setPages(PAGES, 'canvas');
    state.setCurrentPageId('home', 'canvas');
    state.setApp({ appId: 'app-1', appName: 'App', homePageId: 'home' }, 'canvas');
    state.setCurrentMode('view', 'canvas');
    state.setPageSettings({ definition: { properties: { position: 'side', style: 'texticon' }, styles: {} } });
    state.setResolvedValueForOthers({ isPagesSidebarHidden: false, pages: { group: { hidden: true } } }, 'canvas');
  });
  return session.render(<PagesSidebarNavigation {...menuProps} isSidebarPinned />);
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

  test('never shows the hidden group’s pages while the licence is still loading', async () => {
    let release;
    licenceArrives = new Promise((resolve) => (release = resolve));
    try {
      await renderMenu(session, { awaitLicence: false });
      expect(session.store.read((s) => s.isLicenseFetched)).toBe(false);
      expect(menu().queryByText('Secret page')).not.toBeInTheDocument();

      release();
      await waitFor(() => expect(session.store.read((s) => s.isLicenseFetched)).toBe(true));
      await waitFor(() => expect(menu().getByText('Other page')).toBeInTheDocument());
      expect(menu().queryByText('Secret page')).not.toBeInTheDocument();
    } finally {
      release();
      licenceArrives = Promise.resolve();
    }
  });
});

// Collapsing or expanding the side menu animates its width and the header's padding. The menu used to rebuild its
// header (and the whole sidebar) on every render, so nothing could animate: the logo jumped and was squeezed.
describe('side menu collapse and expand', () => {
  test('keeps the same header, so its layout can animate', async () => {
    const session = new AppBuilderTestSession({ scenario });
    await renderMenu(session);
    const header = document.querySelector('.navigation-area .app-name');
    expect(header).toBeInTheDocument();

    session.render(<PagesSidebarNavigation {...menuProps} isSidebarPinned={false} />);
    expect(document.querySelector('.navigation-area')).toHaveClass('icon-only');
    expect(document.querySelector('.navigation-area .app-name')).toBe(header);
  });

  // The page list, its buttons and the footer were rebuilt on every render too, and the menu re-renders on every frame
  // of the collapse animation: the collapse button under the pointer lost its hover state every frame and the page
  // buttons flickered while the menu collapsed or expanded.
  test('keeps the same page list, page buttons and footer while the menu collapses', async () => {
    const session = new AppBuilderTestSession({ scenario });
    await renderMenu(session);
    await session.store.act((state) =>
      state.setPageSettings({
        definition: { properties: { position: 'side', style: 'texticon', collapsable: true }, styles: {} },
      })
    );
    const list = document.querySelector('.navigation-area .pages-wrapper');
    const footer = document.querySelector('.navigation-area .page-dark-mode-btn-wrapper');
    const homeButton = document.querySelector('.navigation-area .tj-list-item[data-id="home"]');
    expect(list).toBeInTheDocument();
    expect(footer).toBeInTheDocument();

    session.render(<PagesSidebarNavigation {...menuProps} isSidebarPinned={false} />);
    expect(document.querySelector('.navigation-area .pages-wrapper')).toBe(list);
    expect(document.querySelector('.navigation-area .page-dark-mode-btn-wrapper')).toBe(footer);
    expect(document.querySelector('.navigation-area .tj-list-item[data-id="home"]')).toBe(homeButton);
  });
});
