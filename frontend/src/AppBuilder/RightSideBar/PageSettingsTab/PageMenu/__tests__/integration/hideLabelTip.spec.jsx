/**
 * On an All released apps item, the "Hide these items on navigation" label is dotted and its
 * hover tip lists what the expression can read. Other items keep a plain label.
 */
import '@/test/setupMsw';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { render } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { AddEditPagePopup } from '../../AddNewPagePopup';

const state = () => useStore.getState();
const hop = () => new Promise((resolve) => setTimeout(resolve, 0));
async function settle() {
  for (let i = 0; i < 5; i++) await hop();
}

const allApps = {
  id: 'nav-all',
  handle: 'all-apps',
  name: 'All apps',
  type: 'all_apps',
  groupByFolder: false,
  components: {},
  disabled: false,
  hidden: false,
};
const link = {
  id: 'nav-url',
  handle: 'docs',
  name: 'Docs link',
  type: 'url',
  url: 'https://example.org',
  openIn: 'new_tab',
  components: {},
  disabled: false,
  hidden: false,
};

beforeEach(() => {
  server.use(
    http.get('http://localhost:3000/api/apps/addable', () => HttpResponse.json({ apps: [] })),
    http.get('http://localhost:3000/api/apps/menu-apps', () => HttpResponse.json({ apps: [] }))
  );
  const s = state();
  s.initializeDependencySlice('canvas');
  s.setPages(
    [{ id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} }, allApps, link],
    'canvas'
  );
  s.setCurrentPageId('home-1', 'canvas');
  s.setComponentNameIdMapping('canvas');
  s.initDependencyGraph('canvas');
  s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  s.setCurrentVersionId('version-1');
});

const open = async (item) => {
  await act(async () => {
    state().setEditingPage(state().modules.canvas.pages.find((p) => p.id === item.id));
    state().setNewPagePopupConfig({ show: true, mode: 'edit', type: item.type });
    await settle();
  });
  await act(async () => render(<AddEditPagePopup darkMode={false} embedded onClose={() => {}} />));
  await act(settle);
};

test('shows what the hide expression can read on hover of the All released apps label', async () => {
  await open(allApps);

  const label = screen.getByText('Hide these items on navigation');
  expect(label).toHaveStyle({ textDecorationStyle: 'dashed' });
  expect(document.querySelector('[data-cy="all-apps-expression-hint"]')).toBeNull();

  // The inspector tooltip opens after a 250ms delay.
  await act(async () => {
    fireEvent.mouseOver(label);
    await new Promise((resolve) => setTimeout(resolve, 400));
  });

  const tip = document.querySelector('[data-cy="all-apps-expression-hint"]');
  expect(tip).toHaveTextContent('Evaluated for each app. True hides the app.');
  expect(tip).toHaveTextContent('app.folder_name');
});

test('keeps a plain hide label on other items', async () => {
  await open(link);

  expect(screen.getByText('Hide this item on navigation')).not.toHaveStyle({ textDecorationStyle: 'dashed' });
});
