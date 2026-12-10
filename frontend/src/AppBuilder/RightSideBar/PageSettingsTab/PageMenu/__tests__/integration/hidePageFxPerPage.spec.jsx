/**
 * "Hide this page on navigation" with fx on belongs to the page it was set on. The right panel keeps one page editor
 * mounted while the selection moves between pages, and the control kept its fx state and code editor from the first
 * page: the next page opened with fx on, showing the first page's expression, and an edit there saved it to that page.
 */
import '@/test/setupMsw';
import React from 'react';
import { render, act, screen } from '@/test/test-utils';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { AddEditPagePopup } from '../../AddNewPagePopup';

const state = () => useStore.getState();
const controls = createAppBuilderControls();

const HOME = { id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} };
const PAGE_1 = {
  id: 'page-1',
  handle: 'page-1',
  name: 'Page 1',
  type: 'default',
  components: {},
  hidden: { value: '{{true}}', fxActive: true },
};
const PAGE_2 = { id: 'page-2', handle: 'page-2', name: 'Page 2', type: 'default', components: {} };

const toggle = () => screen.queryByRole('checkbox', { name: 'Hide this page on navigation' });

beforeEach(() => {
  controls.observers.install();
  controls.geometry.textRange({});
  server.use(http.get('http://localhost:3000/api/apps/addable', () => HttpResponse.json({ apps: [] })));
  const s = state();
  s.initializeDependencySlice('canvas');
  s.setPages([HOME, PAGE_1, PAGE_2], 'canvas');
  s.setCurrentPageId('home-1', 'canvas');
  s.setComponentNameIdMapping('canvas');
  s.initDependencyGraph('canvas');
  s.setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'home-1', slug: 'slug-app-1' }, 'canvas');
  s.setCurrentVersionId('version-1');
  s.setNewPagePopupConfig({ show: true, mode: 'edit', type: 'default' });
});

afterEach(() => controls.restore());

test('moving from a page with fx on to another page shows that page’s own setting', async () => {
  state().setEditingPage(state().modules.canvas.pages.find((p) => p.id === 'page-1'));
  await act(async () => {
    render(<AddEditPagePopup darkMode={false} embedded onClose={() => {}} />);
  });
  // Page 1: fx is on, so the code editor replaces the switch.
  expect(toggle()).not.toBeInTheDocument();

  await act(async () => {
    state().setEditingPage(state().modules.canvas.pages.find((p) => p.id === 'page-2'));
  });

  // Page 2 has no fx: its plain switch shows, off.
  expect(toggle()).toBeInTheDocument();
  expect(toggle()).not.toBeChecked();
  expect(state().modules.canvas.pages.find((p) => p.id === 'page-2').hidden).toBeUndefined();
});
