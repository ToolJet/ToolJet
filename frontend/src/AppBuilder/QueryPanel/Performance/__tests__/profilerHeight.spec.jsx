import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AppBuilderTestSession, seedApp } from '@/test/app-builder';
import { QueryPanel } from '@/AppBuilder/QueryPanel/QueryPanel';
import { RUNTIME_PANEL_COLLAPSED_HEIGHT } from '@/AppBuilder/panelLayout';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import PerformancePanel from '../PerformancePanel';

async function openPanel() {
  const session = new AppBuilderTestSession({
    scenario: { surface: 'app-editor', capabilities: { time: {}, observers: true } },
  });
  seedApp({});
  await session.store.act((s) => {
    s.updateEditingVersion({ id: 'draft-1' });
    s.setSelectedVersion({ name: 'v1' });
    s.setCurrentPageHandle('orders');
    s.queryPanel.setIsQueryPaneExpanded(true);
    s.queryPanel.setRuntimePanelTab('debugger');
  });
  session.render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <QueryPanel darkMode={false} />
    </ModuleProvider>
  );
  return session;
}
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
// The panel loads on first use.
const openPerformance = async () => {
  click('Performance');
  await screen.findByRole('button', { name: 'Record interaction' });
};
const titleBar = () => within(screen.getByRole('group', { name: 'Performance controls' }));
const record = (name, confirm) => {
  fireEvent.click(titleBar().getByRole('button', { name }));
  click(confirm);
};

const warning =
  'Preview reloads this draft and runs its startup queries and actions again, including any that write data, in the selected environment.';

// Break this catches: a second confirmation after the builder has already seen the empty panel warning.
test('PF-25 the empty panel explains startup writes and records the current draft in one click', async () => {
  await openPanel();
  await openPerformance();
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  expect(screen.getByText(warning)).toBeVisible();
  const start = screen.getByRole('button', { name: 'Record page load', description: warning });
  fireEvent.click(start);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.queryByText(warning)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Record page load' })).toBeNull();
  const frame = screen.getByTitle('Performance preview');
  expect(frame.src).toContain('/orders?');
  expect(frame.src).toContain('version=v1');
  const api = { start: jest.fn(), cancel: jest.fn(), isSettled: () => false };
  fireEvent(frame, new CustomEvent('tooljet:profile', { detail: api }));
  expect(api.start).toHaveBeenCalledTimes(1);
  expect(api.start).toHaveBeenCalledWith('load', false);
  click('Cancel');
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  expect(screen.getByRole('button', { name: 'Record page load', description: warning })).toBeEnabled();
});

// Break this catches: bypassing confirmation from the title bar or offering two conflicting actions.
test.each([
  ['Record page load', 'Reload and record'],
  ['Record interaction', 'Open Preview and record'],
])('PF-26 %s in the title bar keeps a single confirmation', async (name, confirm) => {
  await openPanel();
  await openPerformance();
  fireEvent.click(titleBar().getByRole('button', { name }));
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  const dialog = screen.getByRole('alertdialog', { name: 'Confirm recording' });
  expect(within(dialog).getByText(warning)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Record page load' })).toHaveLength(1);
  expect(within(dialog).getByRole('button', { name: confirm })).toBeEnabled();
  click('Cancel');
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  expect(screen.getByRole('button', { name: 'Record page load', description: warning })).toBeEnabled();
});

// Break this catches: a small Debugger panel shows metrics but has room for only one timeline row.
test('PF-10 Performance reserves room for a timeline without overwriting the Debugger height', async () => {
  const session = await openPanel();
  const height = () => session.store.read((s) => s.queryPanel.queryPanelHeight);
  const before = height();
  await openPerformance();
  expect(height()).toBeGreaterThan(before);
  click('Debugger');
  expect(height()).toBe(before);
});

// Break this catches: an upward drag enters the Preview iframe, loses the release and follows the next mouse move.
test('PF-21 dragging Performance over Preview tracks the grab point and commits only on release', async () => {
  const session = await openPanel();
  const height = () => session.store.read((s) => s.queryPanel.queryPanelHeight);
  const debuggerHeight = height();
  await openPerformance();
  record('Record page load', 'Reload and record');
  const frame = screen.getByTitle('Performance preview');
  const initial = height();
  const handle = screen.getByRole('separator', { name: 'Resize runtime panel' });
  const capture = jest.spyOn(handle, 'setPointerCapture');
  const startY = window.innerHeight - initial + 4;
  fireEvent.pointerDown(handle, { clientY: startY, pointerId: 7, button: 0 });
  expect(capture).toHaveBeenCalledWith(7);
  fireEvent.pointerMove(handle, { clientY: startY - 20, pointerId: 7 });
  expect((parseFloat(frame.style.bottom) * window.innerHeight) / 100).toBeCloseTo(initial + 20);
  expect(height()).toBe(initial);
  fireEvent.pointerUp(handle, { clientY: startY - 30, pointerId: 7 });
  expect(height()).toBeCloseTo(initial + 30);
  fireEvent.pointerMove(handle, { clientY: startY + 90, pointerId: 7 });
  expect((parseFloat(frame.style.bottom) * window.innerHeight) / 100).toBeCloseTo(initial + 30);
  click('Cancel');
  click('Debugger');
  expect(height()).toBe(debuggerHeight);
  await openPerformance();
  expect(height()).toBeCloseTo(initial + 30);
});

// Break this catches: pointer cancellation supplies zero coordinates and snaps the panel to its upper limit.
test('PF-22 an interrupted resize ends at the last live position', async () => {
  const session = await openPanel();
  await openPerformance();
  const height = () => session.store.read((s) => s.queryPanel.queryPanelHeight);
  const initial = height();
  const handle = screen.getByRole('separator', { name: 'Resize runtime panel' });
  const startY = window.innerHeight - initial + 2;
  fireEvent.pointerDown(handle, { clientY: startY, pointerId: 3, button: 0 });
  fireEvent.pointerMove(handle, { clientY: startY + 45, pointerId: 3 });
  fireEvent.pointerCancel(handle, { pointerId: 3 });
  expect(height()).toBeCloseTo(initial - 45);
  expect(session.store.read((s) => s.queryPanel.isDraggingQueryPane)).toBe(false);
});

// Break this catches: the regular drawer's limits hide the Performance toolbar or stop a drag just above its initial size.
test('PF-23 Performance can use most of the viewport and leaves room for results when shrunk', async () => {
  const session = await openPanel();
  await openPerformance();
  const height = () => session.store.read((s) => s.queryPanel.queryPanelHeight);
  const handle = screen.getByRole('separator', { name: 'Resize runtime panel' });
  const dragBy = (distance) => {
    const clientY = window.innerHeight - height() + 2;
    fireEvent.pointerDown(handle, { clientY, pointerId: 1, button: 0 });
    fireEvent.pointerUp(handle, { clientY: clientY + distance, pointerId: 1 });
  };
  dragBy(window.innerHeight);
  expect(height() - RUNTIME_PANEL_COLLAPSED_HEIGHT).toBeCloseTo(200);
  fireEvent.keyDown(handle, { key: 'ArrowUp' });
  expect(height() - RUNTIME_PANEL_COLLAPSED_HEIGHT).toBeCloseTo(216);
  dragBy(-window.innerHeight);
  expect(height()).toBeCloseTo(window.innerHeight * 0.85);
});

// Break this catches: the builder showing a stale recording when an old preview connects after a draft change.
test.each(['version', 'environment', 'page'])('PF-12 changing the %s disconnects an active preview', async (change) => {
  const session = await openPanel();
  await openPerformance();
  record('Record page load', 'Reload and record');
  const frame = screen.getByTitle('Performance preview');
  expect(frame.src).toContain('/orders?');
  expect(frame.src).toContain('version=v1');
  const api = { start: jest.fn(), cancel: jest.fn(), isSettled: () => false };
  const connect = () => fireEvent(frame, new CustomEvent('tooljet:profile', { detail: api }));
  connect();
  expect(api.start).toHaveBeenCalledWith('load', false);
  await session.store.act((s) => {
    if (change === 'version') s.updateEditingVersion({ id: 'draft-2' });
    if (change === 'environment') s.setSelectedEnvironment({ id: 'staging' });
    if (change === 'page') s.setCurrentPageId('page-2');
  });
  expect(api.cancel).toHaveBeenCalledTimes(1);
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  connect();
  expect(api.start).toHaveBeenCalledTimes(1);
});

// Break this catches: a blank or unauthorised preview leaving the debugger locked indefinitely.
test('PF-13 a missing preview fails after 30 seconds and can be retried', async () => {
  await openPanel();
  await openPerformance();
  record('Record page load', 'Reload and record');
  act(() => jest.advanceTimersByTime(30000));
  expect(screen.getByText(/Could not connect to Preview/)).toBeVisible();
  expect(screen.queryByTitle('Performance preview')).toBeNull();
  record('Record interaction', 'Open Preview and record');
  expect(screen.getByTitle('Performance preview')).toBeInTheDocument();
  click('Cancel');
  expect(screen.queryByTitle('Performance preview')).toBeNull();
});

// Break this catches: opening Performance before the editor resolves its environment silently returns to Debugger.
test('PF-14 keeps the idle Performance view while the draft environment initializes', async () => {
  const session = await openPanel();
  await openPerformance();
  await session.store.act((s) => s.setSelectedEnvironment({ id: 'dev', name: 'Development' }));
  expect(titleBar().getByRole('button', { name: 'Record page load' })).toBeEnabled();
  expect(screen.queryByTitle('Performance preview')).toBeNull();
});

// Break this catches: looking up a saved recording by label instead of stable ID opens a replacement query.
test('PF-19 navigates to the original query after a rename', async () => {
  const session = new AppBuilderTestSession({ scenario: { surface: 'app-editor', capabilities: { observers: true } } });
  seedApp({});
  await session.store.act((state) => {
    state.dataQuery.setQueries(
      [
        { id: 'original', name: 'renamed', kind: 'restapi', options: {} },
        { id: 'replacement', name: 'list', kind: 'restapi', options: {} },
      ],
      'canvas'
    );
    state.setQueryMapping('canvas');
  });
  const recording = {
    type: 'interaction',
    duration: 100,
    rows: [
      {
        id: 1,
        kind: 'query',
        name: 'list',
        entityId: 'original',
        moduleId: 'canvas',
        start: 2,
        duration: 20,
        status: 'success',
      },
    ],
  };
  session.render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <PerformancePanel recording={recording} />
    </ModuleProvider>
  );
  expect(await screen.findByRole('tab', { name: 'Timeline' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(await screen.findByRole('button', { name: /Open query/ }));
  await waitFor(() => expect(session.store.read((s) => s.queryPanel.selectedQuery?.id)).toBe('original'));
});

// Break this catches: a removed query leaves dead links on an otherwise useful recording.
test('PF-20 deleted source targets keep their recorded timings without editor jumps', async () => {
  const session = new AppBuilderTestSession({ scenario: { surface: 'app-editor', capabilities: { observers: true } } });
  seedApp({});
  const recording = {
    type: 'interaction',
    duration: 100,
    rows: [
      {
        id: 1,
        kind: 'query',
        name: 'removed',
        entityId: 'deleted',
        moduleId: 'canvas',
        start: 2,
        duration: 20,
        status: 'success',
        source: { kind: 'event', eventId: 'deleted-event', ownerId: 'deleted-button' },
      },
    ],
  };
  session.render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <PerformancePanel recording={recording} />
    </ModuleProvider>
  );
  const details = await screen.findByRole('region', { name: 'Activity details' });
  expect(details).toHaveTextContent('removed');
  expect(details).toHaveTextContent('20 ms');
  expect(screen.queryAllByRole('button', { name: /Open query|Open action|View dependencies/ })).toHaveLength(0);
});
