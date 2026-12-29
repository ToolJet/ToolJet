/**
 * The right panel keeps one item editor mounted while the builder clicks from row to row. Each item's
 * hide field must show that item's own saved value, not the one of the item opened before it.
 */
import '@/test/setupMsw';
import React from 'react';
import { act } from '@testing-library/react';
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

const withExpression = {
  id: 'nav-a',
  handle: 'a',
  name: 'Reports link',
  type: 'url',
  url: 'https://example.com',
  openIn: 'new_tab',
  components: {},
  disabled: false,
  hidden: { value: '{{globals.currentUser.email === ""}}', fxActive: true },
};
const shown = {
  id: 'nav-b',
  handle: 'b',
  name: 'Docs link',
  type: 'url',
  url: 'https://example.org',
  openIn: 'new_tab',
  components: {},
  disabled: false,
  hidden: false,
};

beforeEach(() => {
  server.use(http.get('http://localhost:3000/api/apps/addable', () => HttpResponse.json({ apps: [] })));
  // jsdom has no IntersectionObserver; the code editor only uses it to close its preview.
  global.IntersectionObserver =
    global.IntersectionObserver ??
    class {
      observe() {}
      disconnect() {}
    };
  const s = state();
  s.initializeDependencySlice('canvas');
  s.setPages(
    [{ id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} }, withExpression, shown],
    'canvas'
  );
  s.setCurrentPageId('home-1', 'canvas');
  s.setComponentNameIdMapping('canvas');
  s.initDependencyGraph('canvas');
  s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  s.setCurrentVersionId('version-1');
});

const open = (item) =>
  act(async () => {
    state().setEditingPage(state().modules.canvas.pages.find((p) => p.id === item.id));
    state().setNewPagePopupConfig({ show: true, mode: 'edit', type: item.type });
    await settle();
  });

// The hide field's fx state and the code editor's text are per item, so they must not carry over.
test('shows the next item’s own hide value after opening an item with an expression', async () => {
  await open(withExpression);
  const view = await act(async () => render(<AddEditPagePopup darkMode={false} embedded onClose={() => {}} />));
  await act(settle);
  expect(view.container.querySelector('.single-line-codehinter-input')).toHaveTextContent('currentUser');

  await open(shown);

  // Saved as a plain "not hidden": the switch, not the previous item's expression.
  expect(view.container.querySelector('.single-line-codehinter-input')).toBeNull();
  expect(view.getByRole('checkbox', { name: 'Hide this item on navigation' })).not.toBeChecked();
});
