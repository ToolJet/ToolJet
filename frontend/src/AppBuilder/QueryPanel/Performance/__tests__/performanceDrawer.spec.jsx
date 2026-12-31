import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react';
import { AppBuilderTestSession, seedApp } from '@/test/app-builder';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { QueryPanel } from '@/AppBuilder/QueryPanel/QueryPanel';

const button = (name) => screen.getByRole('button', { name });
const click = (name) => fireEvent.click(button(name));

async function setup() {
  const session = new AppBuilderTestSession({
    scenario: { surface: 'app-editor', capabilities: { observers: true } },
  });
  seedApp({});
  await session.store.act((state) => {
    state.updateEditingVersion({ id: 'draft' });
    state.setSelectedVersion({ name: 'v1' });
    state.queryPanel.setIsQueryPaneExpanded(false);
    state.queryPanel.setRuntimePanelTab('inspect');
  });
  session.render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <QueryPanel darkMode={false} />
    </ModuleProvider>
  );
  return session;
}

// Break this catches: hiding Performance behind Debugger or losing the current log filter on return.
test('PF-07 Performance follows Debugger in the drawer and opens directly from the collapsed bar', async () => {
  await setup();
  const tabs = screen.getAllByRole('button', { name: /^(Inspector|Debugger|Performance)$/ });
  expect(tabs.map((tab) => tab.textContent)).toEqual(['Inspector', 'Debugger', 'Performance']);
  click('Performance');
  const controls = await screen.findByRole('group', { name: 'Performance controls' });
  expect(button('Performance')).toHaveClass('active');
  expect(screen.queryByRole('button', { name: 'Logs' })).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Search logs' })).toBeNull();
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  fireEvent.click(within(controls).getByRole('button', { name: 'Close performance' }));
  expect(button('Open performance')).toBeEnabled();
  click('Debugger');
  const search = screen.getByRole('textbox', { name: 'Search logs' });
  fireEvent.change(search, { target: { value: 'orders' } });
  click('Performance');
  click('Debugger');
  expect(screen.getByRole('textbox', { name: 'Search logs' })).toHaveValue('orders');
});

// Break this catches: visiting Performance acknowledges unread errors, or returning opens the wrong tab.
test('PF-27 Performance leaves unread errors for Debugger and toggles independently', async () => {
  const session = await setup();
  await session.store.act((state) => state.debugger.log({ logLevel: 'error', message: 'Query failed' }));
  click('Performance');
  await screen.findByRole('group', { name: 'Performance controls' });
  expect(button(/Debugger/)).toHaveTextContent('1');
  click('Performance');
  click('Open performance');
  expect(button('Performance')).toHaveClass('active');
  expect(button(/Debugger/)).toHaveTextContent('1');
  click(/Debugger/);
  expect(button('Debugger')).toHaveTextContent(/^Debugger$/);
  expect(screen.queryByRole('group', { name: 'Performance controls' })).toBeNull();
});

// Break this catches: a completed recording lost on tab change or an old Preview left over the editor.
test('PF-28 a finished recording survives switching tabs without keeping the Preview iframe', async () => {
  await setup();
  click('Performance');
  const controls = await screen.findByRole('group', { name: 'Performance controls' });
  fireEvent.click(within(controls).getByRole('button', { name: 'Record page load' }));
  click('Reload and record');
  const frame = screen.getByTitle('Performance preview');
  const api = {
    start: jest.fn(),
    cancel: jest.fn(),
    isSettled: () => false,
    stop: () => ({
      type: 'load',
      duration: 300,
      display: 120,
      rows: [{ id: 1, kind: 'query', name: 'getOrders', start: 100, duration: 75, status: 'success' }],
    }),
  };
  fireEvent(frame, new CustomEvent('tooljet:profile', { detail: api }));
  click('Stop recording');
  await screen.findByRole('region', { name: 'Performance timeline' });
  click('Debugger');
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Search logs' })).toBeVisible();
  click('Performance');
  expect(await screen.findByRole('region', { name: 'Performance timeline' })).toHaveTextContent('getOrders');
  expect(screen.queryByTitle('Performance preview')).toBeNull();
});
