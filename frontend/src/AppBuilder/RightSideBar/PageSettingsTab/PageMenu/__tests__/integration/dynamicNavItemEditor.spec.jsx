/**
 * Editing a "Dynamic nav items" item: the add menu offers it, adding creates one item with an empty
 * Items list, its panel previews what the Items resolve to (and what was skipped, before any click),
 * and its Pages panel row shows the live entry count. It is not a page, so it never opens as one.
 */
import '@/test/setupMsw';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render } from '@/test/test-utils';
import { AddEditPagePopup } from '../../AddNewPagePopup';
import { AddNewPageMenu } from '../../AddNewPageMenu';
import { PageMenuItem } from '../../PageMenuItem';

const controls = createAppBuilderControls();
const state = () => useStore.getState();
const HOME = { id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} };
const REPORTS = { id: 'reports-1', handle: 'reports', name: 'Reports', type: 'default', components: {} };
const DYNAMIC = {
  id: 'dyn-1',
  handle: 'sales-regions',
  name: 'Sales regions',
  type: 'dynamic',
  components: {},
  items: JSON.stringify([
    { type: 'default', label: 'Overview', pageHandle: 'reports' },
    { type: 'group', label: 'Regions', pages: [{ type: 'url', label: 'Docs', url: 'https://docs.tooljet.com' }] },
    {
      type: 'custom',
      label: 'South sales',
      events: [
        { action: 'setVariable', key: 'region', value: 'south' },
        { action: 'runQuery', query: 'getSalesByRegon' },
      ],
    },
  ]),
};

const hop = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 5; i++) await hop();
};

const inModule = (children) => (
  <ModuleProvider moduleId="canvas" isModuleMode={false}>
    {children}
  </ModuleProvider>
);

beforeEach(() => {
  controls.observers.install();
  server.use(
    http.post('http://localhost:3000/api/v2/apps/:appId/versions/:versionId/pages', () =>
      HttpResponse.json({}, { status: 201 })
    ),
    http.get('http://localhost:3000/api/apps/addable', () => HttpResponse.json({ apps: [] }))
  );
  const s = state();
  act(() => {
    s.initializeDependencySlice('canvas');
    s.setPages([HOME, REPORTS, DYNAMIC], 'canvas');
    s.setCurrentPageId('home-1', 'canvas');
    s.setComponentNameIdMapping('canvas');
    s.setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'home-1', slug: 'slug-app-1' }, 'canvas');
    s.setCurrentVersionId('version-1');
    s.setPageSettings(s.computePageSettings({}), 'canvas');
    s.setActiveRightSideBarTab(null);
    s.setRightSidebarOpen(false);
  });
});

afterEach(async () => {
  await act(settle);
  while (state().isExposedValueBatching()) state().flushExposedValueBatch();
  controls.restore();
});

test('the add menu offers dynamic nav items', () => {
  const { unmount } = render(inModule(<AddNewPageMenu darkMode={false} />));

  fireEvent.click(screen.getByRole('button', { name: 'Add nav item' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add dynamic nav items' }));

  expect(state().newPagePopupConfig).toMatchObject({ show: true, mode: 'add', type: 'dynamic' });
  unmount();
});

test('adding creates one dynamic item with an empty Items list', async () => {
  act(() => state().setNewPagePopupConfig({ show: true, mode: 'add', type: 'dynamic' }));

  await act(async () => {
    render(inModule(<AddEditPagePopup darkMode={false} />));
  });
  await act(settle);

  const created = state().modules.canvas.pages.filter((page) => page.type === 'dynamic' && page.id !== 'dyn-1');
  expect(created).toEqual([expect.objectContaining({ name: 'Dynamic 1', items: '[]', isPageGroup: false })]);
});

// The panel renders once before the new item exists (page undefined). Ordinary pages have no
// sourceItemId either, so the preview took them as its entries and crashed on a custom nav item.
test('adding does not crash in an app that already has a custom nav item', async () => {
  const CUSTOM = { id: 'custom-1', handle: 'help', name: 'Help', type: 'custom', components: {} };
  act(() => {
    state().setPages([HOME, REPORTS, CUSTOM], 'canvas');
    state().setNewPagePopupConfig({ show: true, mode: 'add', type: 'dynamic' });
  });

  await act(async () => {
    render(inModule(<AddEditPagePopup darkMode={false} />));
  });
  await act(settle);

  expect(screen.getByText('Resolves to 0 entries')).toBeInTheDocument();
});

test('the panel previews what the Items resolve to and lists what was skipped, without page-only fields', () => {
  act(() => {
    state().setEditingPage(DYNAMIC);
    state().setNewPagePopupConfig({ show: true, mode: 'edit', type: 'dynamic' });
  });

  render(inModule(<AddEditPagePopup darkMode={false} />));

  expect(screen.getByText('Edit nav item')).toBeInTheDocument();
  expect(screen.getByText('Resolves to 4 entries · 1 warning')).toBeInTheDocument();
  expect(screen.getByText('Page · reports')).toBeInTheDocument();
  expect(screen.getByText('Group · 1')).toBeInTheDocument();
  expect(screen.getByText('URL · new tab')).toBeInTheDocument();
  expect(screen.getByText('Custom · 1 action')).toBeInTheDocument();
  expect(screen.getByText('runQuery "getSalesByRegon": no query with this name.')).toBeInTheDocument();
  // Each entry has its own icon, and an entry is hidden by leaving it out of the Items.
  expect(screen.queryByText('Icon')).not.toBeInTheDocument();
  expect(screen.queryByText(/on navigation/)).not.toBeInTheDocument();
});

test('its Pages panel row shows the live entry count, and clicking it opens the panel, not a page', () => {
  const { container, unmount } = render(inModule(<PageMenuItem page={DYNAMIC} darkMode={false} />));

  expect(screen.getByText('Dynamic · 4 entries')).toBeInTheDocument();
  fireEvent.click(container.querySelector('.page-menu-item'));

  expect(state().getCurrentPageId('canvas')).toBe('home-1');
  expect(state().newPagePopupConfig).toMatchObject({ mode: 'edit', type: 'dynamic' });
  // Only the options button: no Go to page, since the item is not a page.
  expect(container.querySelectorAll('.action-btn-wrapper .icon-btn')).toHaveLength(1);
  unmount();
});
