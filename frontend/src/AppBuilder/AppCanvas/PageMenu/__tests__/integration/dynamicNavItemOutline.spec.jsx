/**
 * While the builder edits a "Dynamic nav items" item, the canvas menu outlines the entries it generated,
 * so the builder sees which entries come from it. Only in the editor, and only while its panel is open.
 */
import React from 'react';
import { act, screen } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';
import { render } from '@/test/test-utils';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { RenderPageAndPageGroup } from '../../PageGroup';

const controls = createAppBuilderControls();
const HOME = { id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} };
const DYNAMIC = { id: 'dyn-1', handle: 'regions', name: 'Regions', type: 'dynamic', items: '[]' };
const ENTRY = {
  id: 'dyn-1:dyn:0',
  handle: 'dyn-1:dyn:0',
  name: 'North',
  type: 'url',
  url: 'n.com',
  isGeneratedAppLink: true,
  sourceItemId: 'dyn-1',
};

beforeEach(() => {
  controls.observers.install();
  act(() => {
    const s = useStore.getState();
    s.initializeDependencySlice('canvas');
    s.setPages([HOME, DYNAMIC], 'canvas');
    s.setCurrentPageId('home-1', 'canvas');
    s.setEditingPage(DYNAMIC);
    s.setActiveRightSideBarTab(RIGHT_SIDE_BAR_TAB.PAGE_CONFIGURATION);
    s.setRightSidebarOpen(true);
  });
});

afterEach(() => controls.restore());

const renderMenu = (currentMode) =>
  render(
    <RenderPageAndPageGroup
      isLicensed
      switchPageWrapper={() => {}}
      pages={[HOME, ENTRY]}
      labelStyle={{}}
      computedStyles={{}}
      darkMode={false}
      visibleLinks={[HOME, ENTRY]}
      overflowLinks={[]}
      position="side"
      isSidebarPinned
      currentMode={currentMode}
      currentPageId="home-1"
      homePageId="home-1"
    />
  );

const isOutlined = (name) => screen.getByRole('button', { name }).classList.contains('tj-list-item-dynamic-source');

test('outlines the entries of the dynamic item being edited, and nothing else', () => {
  renderMenu('edit');

  expect(isOutlined('North')).toBe(true);
  expect(isOutlined('Home')).toBe(false);
});

test('does not outline once its panel is closed, or in the viewer', () => {
  act(() => useStore.getState().setRightSidebarOpen(false));
  const { unmount } = renderMenu('edit');
  expect(isOutlined('North')).toBe(false);
  unmount();

  act(() => useStore.getState().setRightSidebarOpen(true));
  renderMenu('view');
  expect(isOutlined('North')).toBe(false);
});
