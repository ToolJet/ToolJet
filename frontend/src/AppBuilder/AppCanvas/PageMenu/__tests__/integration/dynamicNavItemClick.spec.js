/**
 * Clicking an entry generated from a "Dynamic nav items" item: a page entry opens the page it
 * points at, and a custom entry runs its own events, in order, as Event Manager actions.
 */
import { waitFor } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';

const HOME = { id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} };
const SALES = { id: 'sales-1', handle: 'sales', name: 'Sales', type: 'default', components: {} };
const state = () => useStore.getState();

beforeEach(() => {
  const s = state();
  s.initializeDependencySlice('canvas');
  s.setPages([HOME, SALES], 'canvas');
  s.setCurrentPageId('home-1', 'canvas');
  s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  s.setCurrentMode('edit', 'canvas');
  s.setEditorLoading(false, 'canvas');
});

const click = (entry) => state().switchPageWrapper(entry, state().getCurrentPageId('canvas'), 'canvas');

test('a page entry opens the page it points at', async () => {
  click({ id: 'd1:dyn:0', handle: 'd1:dyn:0', name: 'North', type: 'default', targetPageId: 'sales-1' });

  await waitFor(() => expect(state().getCurrentPageId('canvas')).toBe('sales-1'));
});

test('a page entry does nothing when its page is already open', () => {
  state().setCurrentPageId('sales-1', 'canvas');

  expect(click({ id: 'd1:dyn:0', handle: 'd1:dyn:0', type: 'default', targetPageId: 'sales-1' })).toBe(false);
});

test('a custom entry runs its events in order', async () => {
  click({
    id: 'd1:dyn:1',
    handle: 'd1:dyn:1',
    name: 'South sales',
    type: 'custom',
    dynamicEvents: [
      { action: 'setVariable', key: 'region', value: 'south' },
      { action: 'switchPage', pageHandle: 'sales' },
    ],
  });

  await waitFor(() => expect(state().getCurrentPageId('canvas')).toBe('sales-1'));
  expect(state().resolvedStore.modules.canvas.exposedValues.variables).toMatchObject({ region: 'south' });
});

test('the dynamic item itself is not a page, so following it does nothing', () => {
  expect(click({ id: 'dyn-1', handle: 'regions', name: 'Regions', type: 'dynamic', items: '[]' })).toBe(false);
  expect(state().getCurrentPageId('canvas')).toBe('home-1');
});
