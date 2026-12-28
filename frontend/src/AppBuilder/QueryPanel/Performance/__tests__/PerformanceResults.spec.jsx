import React from 'react';
import { fireEvent, render, screen, userEvent, within } from '@/test/test-utils';
import PerformanceResults from '../PerformanceResults';

const query = {
  id: 1,
  kind: 'query',
  name: 'getOrders',
  entityId: 'orders-id',
  moduleId: 'canvas',
  start: 150,
  duration: 800,
  status: 'success',
  trigger: 'Run on page load',
};
const recording = {
  type: 'load',
  duration: 4800,
  display: 860,
  longTasksSupported: true,
  endedBy: 'settled',
  rows: [
    query,
    { ...query, id: 2, start: 650, status: 'error', trigger: 'On page load' },
    { id: 3, kind: 'event', name: 'Show alert', start: 530, duration: 120, trigger: 'Button1 · On click', dispatch: 1 },
    {
      id: 4,
      kind: 'js',
      status: 'success',
      name: 'formatOrders',
      start: 1450,
      duration: 1650,
      entityId: 'js-id',
      trigger: 'App action',
    },
    { id: 5, kind: 'busy', name: 'Browser task', start: 1450, duration: 2100 },
    { id: 6, kind: 'screen', name: 'First display', start: 860, duration: 0 },
  ],
};

const details = () => screen.getByRole('region', { name: 'Activity details' });
const timeline = () => screen.getByRole('region', { name: 'Performance timeline' });
const summary = () => screen.getByRole('group', { name: 'Recording summary' });
const findings = () => screen.getByRole('region', { name: 'Findings' });
const click = (name, scope = screen) => fireEvent.click(scope.getByRole('button', { name }));
const tab = (name) => screen.getByRole('tab', { name });
const openTab = (name) => fireEvent.mouseDown(tab(name), { button: 0 });

// Break this catches: bringing back component counts or other extra summary metrics.
test('PERF-R01 shows display, freeze and query metrics on page load', () => {
  render(<PerformanceResults recording={recording} />);
  const metrics = within(summary()).getAllByText(/^(First display|Longest freeze|Queries|Component updates)$/);
  expect(metrics).toHaveLength(3);
  expect(summary()).toHaveTextContent(/First display860 ms/);
  expect(summary()).toHaveTextContent(/Longest freeze2.1 s/);
  expect(summary()).toHaveTextContent(/Queries3/);
  expect(summary()).not.toHaveTextContent(/Component updates/);
  expect(summary()).not.toHaveTextContent(/Recording|Events|Renders/);
});

// Break this catches: folding later calls into the first row hides the action between two executions.
test('PERF-R02 shows each query at its start time with its own trigger, status and source', () => {
  const onOpenQuery = jest.fn();
  render(<PerformanceResults recording={recording} onOpenQuery={onOpenQuery} />);
  openTab('Timeline');
  const buttons = within(timeline()).getAllByRole('button');
  expect(buttons[0]).toHaveAccessibleName(/getOrders · Run 1.*Run on page load/);
  expect(buttons[1]).toHaveAccessibleName(/Show alert/);
  expect(buttons[2]).toHaveAccessibleName(/getOrders · Run 2.*On page load/);
  fireEvent.click(buttons[2]);
  expect(details()).toHaveTextContent('Run 2 started at650 ms');
  expect(details()).toHaveTextContent('Error');
  fireEvent.click(buttons[0]);
  expect(details()).toHaveTextContent('Run 1 started at150 ms');
  expect(details()).toHaveTextContent('Success');
  click(/Open query/, within(details()));
  expect(onOpenQuery).toHaveBeenCalledWith(expect.objectContaining({ entityId: 'orders-id', name: 'getOrders' }));
});

// Break this catches: listing unrelated activity in freeze details.
test('PERF-R03 links a browser task to the overlapping query run', () => {
  render(<PerformanceResults recording={recording} />);
  openTab('Timeline');
  click(/^Browser task/, within(timeline()));
  expect(details()).toHaveTextContent('Blocked for2.1 s');
  const links = within(details())
    .getAllByRole('button')
    .map((b) => b.textContent);
  expect(links).toEqual(['formatOrders']);
  expect(details()).toHaveTextContent(/Overlap alone does not establish a cause/);
});

// Break this catches: Code Mode showing invented Visual Builder metrics or a reassuring zero freeze.
test('PERF-R04 keeps Code Mode limits visible', () => {
  const codeRecording = {
    ...recording,
    isCodeMode: true,
    rows: [query],
  };
  const { rerender } = render(<PerformanceResults recording={codeRecording} />);
  expect(summary()).not.toHaveTextContent('Component updates');
  expect(summary()).toHaveTextContent(/Longest freezeNone observedApp frame may not be observed/);
  expect(screen.getByText(/isolated frame/)).toBeInTheDocument();
  rerender(<PerformanceResults recording={{ ...codeRecording, longTasksSupported: false }} />);
  expect(summary()).toHaveTextContent(/Longest freezeUnsupported/);
});

// Break this catches: merging module instances, or presenting pending work as complete.
test('PERF-R05 separates module instances and marks pending work as incomplete', () => {
  const rows = [
    { ...query, status: 'pending' },
    { ...query, id: 2, moduleId: 'module-a' },
  ];
  render(<PerformanceResults recording={{ ...recording, rows, pending: 1 }} />);
  expect(screen.getByText(/Incomplete result: 1 activity still pending at stop/)).toBeInTheDocument();
  openTab('Suggestions');
  expect(findings()).toHaveTextContent('getOrders still pending at stop');
  openTab('Timeline');
  expect(within(timeline()).getAllByRole('button', { name: /^getOrders$/ })).toHaveLength(2);
});

// Break this catches: showing a Run query wrapper as its own row next to the run it started.
test('PERF-R06 opens the configured action from its single measured query row', () => {
  const rows = [
    { id: 1, kind: 'input', name: 'Click', start: 0, duration: 0 },
    {
      ...query,
      id: 2,
      start: 6,
      duration: 80,
      trigger: 'Refresh · On click',
      source: { kind: 'event', eventId: 'e1', ownerId: 'button' },
    },
  ];
  const onOpenAction = jest.fn();
  render(<PerformanceResults recording={{ ...recording, type: 'interaction', rows }} onOpenAction={onOpenAction} />);
  const labels = within(timeline())
    .getAllByRole('button', { pressed: false })
    .concat(within(timeline()).queryAllByRole('button', { pressed: true }))
    .map((b) => b.textContent);
  expect(labels).toContain('getOrders');
  expect(labels.some((label) => /Run query/.test(label))).toBe(false);
  click('getOrders', within(timeline()));
  click('Open action', within(details()));
  expect(onOpenAction).toHaveBeenCalledWith({ kind: 'event', eventId: 'e1', ownerId: 'button' });
});

// Break this catches: 25 identical rows for one success handler, or names that come from resolved values.
test('PERF-R07 groups sequential variable actions under their triggering run', () => {
  const rows = [
    { ...query, id: 1, start: 10, duration: 100, trigger: 'Refresh · On click' },
    ...Array.from({ length: 25 }, (_, i) => ({
      id: i + 2,
      kind: 'event',
      name: 'Set variable',
      actionId: 'set-custom-variable',
      detail: `returnHub${String(i + 1).padStart(2, '0')}`,
      start: 110 + i,
      duration: 0.4,
      parent: 1,
      dispatch: 7,
      trigger: 'getOrders · On success',
    })),
  ];
  const onViewDependencies = jest.fn();
  render(
    <PerformanceResults
      recording={{ ...recording, type: 'interaction', rows }}
      onViewDependencies={onViewDependencies}
    />
  );
  openTab('Suggestions');
  expect(findings()).toHaveTextContent('getOrders · On success set 25 variables in sequence');
  openTab('Timeline');
  const group = within(timeline()).getByRole('button', { name: 'getOrders · On success → 25 actions' });
  fireEvent.click(group);
  expect(details()).toHaveTextContent('Set variable · returnHub01');
  expect(details()).toHaveTextContent('Set variable · returnHub25');
  click(/From getOrders/, within(details()));
  expect(details()).toHaveTextContent('Then: getOrders · On success → 25 actions');
  click('Then: getOrders · On success → 25 actions', within(details()));
  click('View dependencies of returnHub07', within(details()));
  expect(onViewDependencies).toHaveBeenCalledWith({ kind: 'variable', id: 'app:returnHub07' });
  click('Expand getOrders · On success → 25 actions', within(timeline()));
  expect(within(timeline()).getAllByRole('button', { name: /^Set variable · returnHub/ })).toHaveLength(25);
});

// Break this catches: stale component data leaving a selectable row or an empty details pane.
test('PERF-R08 ignores component counts in an otherwise empty interaction', () => {
  const interaction = {
    ...recording,
    type: 'interaction',
    rows: [],
    components: [{ name: 'OrdersTable', entityId: 'table-id', moduleId: 'canvas', count: 24 }],
    commits: 24,
  };
  render(<PerformanceResults recording={interaction} />);
  expect(summary()).not.toHaveTextContent(/Component updates|First display/);
  expect(screen.getByText('No activity recorded')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Component updates' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Activity details' })).toBeNull();
});

// Break this catches: inferring network or database time by subtracting server time from the request.
test('PERF-R09 shows the measured query breakdown without derived network time', () => {
  const timed = { ...query, timing: { request: 120, server: 45, transform: 8 } };
  render(<PerformanceResults recording={{ ...recording, rows: [timed] }} />);
  click('getOrders', within(timeline()));
  const breakdown = within(details()).getByLabelText('Query timing');
  expect(breakdown).toHaveTextContent('Client elapsed800 ms');
  expect(breakdown).toHaveTextContent('Request120 ms');
  expect(breakdown).toHaveTextContent('Server connector run45 ms · reported by the server, within the request');
  expect(breakdown).toHaveTextContent('Transformation8 ms');
  expect(breakdown).not.toHaveTextContent(/75 ms|network|database/i);
});

// Break this catches: dependency navigation in standalone Preview, or for modules.
test('PERF-R10 offers configured dependencies only when the editor provides them', () => {
  const onViewDependencies = jest.fn();
  const { rerender } = render(<PerformanceResults recording={recording} />);
  openTab('Timeline');
  click(/getOrders · Run 1/, within(timeline()));
  expect(within(details()).queryByRole('button', { name: /View dependencies/ })).toBeNull();
  rerender(<PerformanceResults recording={recording} onViewDependencies={onViewDependencies} />);
  click(/View dependencies/, within(details()));
  expect(onViewDependencies).toHaveBeenCalledWith({ kind: 'query', id: 'orders-id' });
  expect(details()).toHaveTextContent(/configured references, not measured work/);
});

// Break this catches: presenting first display as data readiness.
test('PERF-R11 distinguishes first display from data readiness', () => {
  render(<PerformanceResults recording={recording} />);
  expect(summary()).toHaveTextContent(/First display860 msQueries finished at 3.1 s/);
});

// Break this catches: suggestions and the timeline competing for space below the metrics.
test('PERF-R12 starts on Timeline even with findings and opens the inspected activity on Timeline', () => {
  render(<PerformanceResults recording={recording} />);
  const tabs = screen.getByRole('tablist', { name: 'Performance results' });
  expect(summary().compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(tabs).getAllByRole('tab')).toEqual([tab('Timeline'), tab('Suggestions')]);
  expect(tab('Timeline')).toHaveAttribute('aria-selected', 'true');
  expect(timeline()).toBeVisible();
  expect(tab('Suggestions')).toHaveTextContent('Suggestions3');
  openTab('Suggestions');
  expect(screen.queryByRole('region', { name: 'Performance timeline' })).toBeNull();
  const titles = within(findings())
    .getAllByText(/./, { selector: 'strong' })
    .map((node) => node.textContent);
  expect(titles).toEqual(['getOrders ran twice during startup', 'RunJS formatOrders took 1.65 s', 'getOrders failed']);
  click('Inspect', within(findings().children[1]));
  expect(tab('Timeline')).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByRole('region', { name: 'Findings' })).toBeNull();
  expect(summary()).toBeVisible();
  expect(details()).toHaveTextContent('formatOrders');
});

// Break this catches: a recording with no findings opens on a blank page or has no way to check for suggestions.
test('PERF-R23 opens Timeline without suggestions and supports arrow keys between tabs', async () => {
  const user = userEvent.setup();
  render(<PerformanceResults recording={{ ...recording, rows: [query] }} />);
  expect(tab('Timeline')).toHaveAttribute('aria-selected', 'true');
  expect(timeline()).toHaveTextContent('getOrders');
  await user.click(tab('Timeline'));
  await user.keyboard('{ArrowRight}');
  expect(await screen.findByRole('tabpanel', { name: 'Suggestions' })).toHaveTextContent('No suggestions');
  expect(tab('Suggestions')).toHaveFocus();
  expect(screen.queryByRole('separator', { name: 'Resize timeline' })).toBeNull();
  await user.keyboard('{ArrowLeft}');
  expect(await screen.findByRole('tabpanel', { name: 'Timeline' })).toBeVisible();
});

// Break this catches: a metric changes a hidden selection, or a tab switch discards the chosen query run.
test('PERF-R24 metrics reveal Timeline and both tabs keep the selection across tab switches', () => {
  render(<PerformanceResults recording={recording} surface="editor" />);
  openTab('Suggestions');
  click(/Longest freeze/, within(summary()));
  expect(tab('Timeline')).toHaveAttribute('aria-selected', 'true');
  expect(details()).toHaveTextContent('Blocked for2.1 s');
  click(/getOrders · Run 1/, within(timeline()));
  openTab('Suggestions');
  expect(findings()).toBeVisible();
  openTab('Timeline');
  expect(within(timeline()).getByRole('button', { name: /getOrders · Run 1/ })).toHaveAttribute('aria-pressed', 'true');
  expect(details()).toHaveTextContent('Run 1 started at150 ms');
});

// Break this catches: overlapping runs of one query collapsing into one status.
test('PERF-R13 keeps concurrent and failed runs of one query independent', () => {
  const rows = [
    { ...query, id: 1, start: 10, duration: 300, trigger: 'A · On click' },
    { ...query, id: 2, start: 20, duration: 100, status: 'error', trigger: 'B · On click' },
  ];
  render(<PerformanceResults recording={{ ...recording, type: 'interaction', rows }} />);
  openTab('Timeline');
  click(/Run 2.*B · On click/, within(timeline()));
  expect(details()).toHaveTextContent('Error');
  click(/Run 1.*A · On click/, within(timeline()));
  expect(details()).toHaveTextContent('Success');
});

// Break this catches: the editor's Preview presenting its timings as standalone measurements.
test('PERF-R14 notes the shared editor thread on the editor surface only', () => {
  const { rerender } = render(<PerformanceResults recording={recording} surface="editor" />);
  expect(screen.getByText(/shares the browser with the editor/)).toBeInTheDocument();
  rerender(<PerformanceResults recording={recording} />);
  expect(screen.queryByText(/shares the browser with the editor/)).toBeNull();
});

// Break this catches: an Inspect button that changes nothing visible, including on the finding selected by default.
test("PERF-R15 Inspect marks its finding and moves focus to that finding's details", () => {
  render(<PerformanceResults recording={recording} />);
  openTab('Suggestions');
  const inspect = within(findings()).getAllByRole('button', { name: 'Inspect' });
  expect(inspect.length).toBeGreaterThan(1);
  fireEvent.click(inspect[0]);
  expect(inspect[0]).toHaveAttribute('aria-pressed', 'true');
  expect(details()).toHaveFocus();
  const first = details().textContent;
  openTab('Suggestions');
  fireEvent.click(inspect[1]);
  expect(inspect[1]).toHaveAttribute('aria-pressed', 'true');
  expect(inspect[0]).toHaveAttribute('aria-pressed', 'false');
  expect(details()).toHaveFocus();
  expect(details().textContent).not.toBe(first);
});

// Break this catches: a fixed split between the timeline and its details.
test('PERF-R16 the divider between timeline and details resizes by pointer or keyboard within bounds', () => {
  window.sessionStorage.clear();
  render(<PerformanceResults recording={recording} />);
  openTab('Timeline');
  const panes = document.querySelector('.perf-panes');
  panes.getBoundingClientRect = () => ({ left: 0, right: 1000, width: 1000, top: 0, bottom: 300, height: 300 });
  details().getBoundingClientRect = () => ({ width: 300 });
  const divider = screen.getByRole('separator', { name: 'Resize timeline' });
  expect(divider).toHaveAttribute('aria-orientation', 'vertical');
  fireEvent.pointerDown(divider, { clientX: 700, pointerId: 1, button: 0 });
  fireEvent.pointerMove(divider, { clientX: 400, pointerId: 1 });
  fireEvent.pointerUp(divider, { clientX: 400, pointerId: 1 });
  expect(panes.style.getPropertyValue('--perf-details-width')).toBe('600px');
  fireEvent.keyDown(divider, { key: 'ArrowRight' });
  expect(panes.style.getPropertyValue('--perf-details-width')).toBe('584px');
  fireEvent.keyDown(divider, { key: 'Home' });
  expect(panes.style.getPropertyValue('--perf-details-width')).toBe('720px');
  fireEvent.keyDown(divider, { key: 'End' });
  expect(panes.style.getPropertyValue('--perf-details-width')).toBe('220px');
});

// Break this catches: a divider grabbed off centre jumps and a cancelled drag snaps the details fully open.
test('PERF-R21 the timeline divider follows the captured pointer until cancellation', () => {
  window.sessionStorage.clear();
  render(<PerformanceResults recording={recording} />);
  openTab('Timeline');
  const panes = document.querySelector('.perf-panes');
  panes.getBoundingClientRect = () => ({ right: 1050, width: 1000 });
  details().getBoundingClientRect = () => ({ width: 300 });
  const divider = screen.getByRole('separator', { name: 'Resize timeline' });
  const width = () => panes.style.getPropertyValue('--perf-details-width');
  fireEvent.pointerDown(divider, { clientX: 745, pointerId: 3, button: 0 });
  fireEvent.pointerMove(divider, { clientX: 645, pointerId: 3 });
  expect(width()).toBe('400px');
  fireEvent.pointerMove(divider, { clientX: 930, pointerId: 5 });
  expect(width()).toBe('400px');
  fireEvent.pointerCancel(divider, { pointerId: 3 });
  fireEvent.pointerMove(divider, { clientX: 700, pointerId: 3 });
  expect(width()).toBe('400px');
});

// Break this catches: the first arrow press after narrowing the drawer does nothing because the saved width no longer fits.
test('PERF-R22 resizing by keyboard starts at the visible timeline edge', () => {
  window.sessionStorage.clear();
  render(<PerformanceResults recording={recording} />);
  openTab('Timeline');
  const panes = document.querySelector('.perf-panes');
  const divider = screen.getByRole('separator', { name: 'Resize timeline' });
  panes.getBoundingClientRect = () => ({ right: 1000, width: 1000 });
  fireEvent.keyDown(divider, { key: 'Home' });
  panes.getBoundingClientRect = () => ({ right: 800, width: 800 });
  fireEvent.keyDown(divider, { key: 'ArrowRight' });
  expect(panes.style.getPropertyValue('--perf-details-width')).toBe('504px');
});

// Break this catches: removing the Run query wrapper disconnects the actual child invocation.
test('PERF-R20 follows a nested query to its specific run and back', () => {
  const child = { kind: 'js', name: 'formatOrders', entityId: 'js', status: 'success', duration: 40 };
  const rows = [
    { ...query, id: 0, start: 1, duration: 10 },
    { ...child, id: 1, start: 12, parent: 0, trigger: 'getOrders · On success' },
    { ...child, id: 2, start: 60, trigger: 'Another click' },
  ];
  render(<PerformanceResults recording={{ ...recording, rows }} />);
  openTab('Timeline');
  click('getOrders', within(timeline()));
  click(/Then: formatOrders.*run 1/i, within(details()));
  expect(details()).toHaveTextContent('Run 1 started at12 ms');
  click(/From getOrders/, within(details()));
  expect(details()).toHaveTextContent('Managed query');
});

// Break this catches: Inspect selects the first invocation even though the later one failed.
test('PERF-R25 failure and freeze links select the exact matching activity', () => {
  const rows = [...recording.rows, { id: 7, kind: 'busy', start: 20, duration: 75 }];
  render(<PerformanceResults recording={{ ...recording, rows }} />);
  openTab('Suggestions');
  click('Inspect', within(findings().lastElementChild));
  expect(details()).toHaveTextContent('Run 2 started at650 ms');
  click(/Longest freeze/, within(summary()));
  expect(details()).toHaveTextContent('Blocked for2.1 s');
});

// Break this catches: treating every unexecuted query or same-named scoped variable as unused.
test('PERF-R26 suggests only unreferenced definitions and keeps their values private', () => {
  const definitions = [
    { scope: 'app', name: 'selection', value: 'private' },
    { scope: 'page', name: 'selection', value: 'private' },
  ];
  const queries = [
    { id: 'orders-id', name: 'getOrders' },
    {
      id: 'boot',
      name: 'bootstrap',
      kind: 'runjs',
      options: { runOnPageLoad: true, code: 'return variables.selection + queries.source.data' },
    },
    { id: 'source', name: 'source' },
    { id: 'old', name: 'oldLookup' },
  ];
  const getAppState = () => ({
    dataQuery: { queries: { modules: { canvas: queries } } },
    modules: { canvas: { queryNameIdMapping: { source: 'source' } } },
    dependencyGraph: { modules: { canvas: { graph: { getDirectDependencies: () => [] } } } },
    getVariableDefinitions: () => definitions,
  });
  render(<PerformanceResults recording={{ ...recording, rows: [query] }} getAppState={getAppState} />);
  openTab('Suggestions');
  expect(findings()).toHaveTextContent('oldLookup');
  expect(findings()).toHaveTextContent('Page · selection');
  expect(findings()).not.toHaveTextContent(/App · selection|private|bootstrap|getOrders|source/);
  expect(within(findings()).queryByRole('button', { name: 'Inspect' })).toBeNull();
});

// Break this catches: native titles cover the timeline, or the second line clips without an accessible tooltip.
test('PERF-R27 shows the full run label and trigger only when clipped', async () => {
  render(<PerformanceResults recording={recording} />);
  openTab('Timeline');
  const button = within(timeline()).getByRole('button', { name: /getOrders · Run 1/ });
  expect(button.querySelector('[title]')).toBeNull();
  fireEvent.focus(button);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.blur(button);
  const trigger = within(button).getByText('Run on page load');
  Object.defineProperty(trigger, 'scrollWidth', { value: 300 });
  fireEvent.focus(button);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('getOrders · Run 1 · Run on page load');
});
