/**
 * Bottom-panel Debugger: the log list on the left follows the search box, the level filter and the
 * page scope; the detail pane on the right follows the list; Clear empties both.
 */
import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import RuntimeDebugger from '@/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger';
import { registerCodeOpener } from '@/AppBuilder/QueryPanel/RuntimeDebugger/navigateToLog';
import { seedApp, componentDefinition } from '@/test/app-builder';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render } from '@/test/test-utils';

const controls = createAppBuilderControls();
const state = () => useStore.getState();
const list = () => screen.getByRole('list', { name: 'Logs' });
const detail = () => screen.getByRole('region', { name: 'Selected log' });
const rows = () => within(list()).queryAllByRole('button');

const query = (logLevel, key, message) => ({ logLevel, type: 'query', key, message });

beforeEach(() => {
  controls.observers.install();
  seedApp({ c1: componentDefinition('c1', 'button1', 'Button') });
  // The store stamps each log with the page it arrived on, so log one while on another page.
  act(() => {
    state().setPages(
      [...state().modules.canvas.pages, { id: 'page-2', handle: 'second', name: 'Second', components: {} }],
      'canvas'
    );
    state().setCurrentPageId('page-2', 'canvas');
    state().debugger.log(query('error', 'otherPageQuery', 'timed out'));
    state().setCurrentPageId('page-1', 'canvas');
    state().debugger.logMultiple([
      query('error', 'fetchOrders', 'connection refused'),
      query('success', 'fetchUsers', 'Completed'),
    ]);
  });
  render(<RuntimeDebugger darkMode={false} onClose={() => {}} />);
});

afterEach(() => controls.restore());

test('lists the logs of the current page and shows the first one in the detail pane', () => {
  expect(rows()).toHaveLength(2);
  expect(list()).not.toHaveTextContent('timed out');
  expect(detail()).toHaveTextContent('fetchOrders');
  expect(detail()).toHaveTextContent('connection refused');
});

test('clicking a log shows that log in the detail pane', () => {
  fireEvent.click(within(list()).getByRole('button', { name: /Completed/ }));

  expect(detail()).toHaveTextContent('fetchUsers');
  expect(detail()).not.toHaveTextContent('connection refused');
});

test('typing in the search box keeps only the matching logs', () => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Search logs' }), { target: { value: 'users' } });

  expect(rows()).toHaveLength(1);
  expect(list()).toHaveTextContent('Completed');
  expect(detail()).toHaveTextContent('fetchUsers');
});

// Break this catches (UC-25): the debugger words its no-match state apart from every other panel.
test('a search with no match shows the shared no-match state, which clears the search', () => {
  const search = screen.getByRole('textbox', { name: 'Search logs' });
  fireEvent.change(search, { target: { value: 'zzqqxx' } });

  expect(within(list()).queryAllByRole('button', { name: /Completed|Failed/ })).toHaveLength(0);
  expect(list()).toHaveTextContent('No matches for “zzqqxx”');

  fireEvent.click(within(list()).getByRole('button', { name: 'Clear search' }));
  expect(search).toHaveValue('');
});

test('the level filter keeps only logs of that level', () => {
  fireEvent.click(screen.getByRole('tab', { name: /Success/ }));

  expect(rows()).toHaveLength(1);
  expect(list()).toHaveTextContent('Completed');
});

test('"All pages" adds the logs of other pages', () => {
  fireEvent.click(screen.getByRole('radio', { name: 'All pages' }));

  expect(rows()).toHaveLength(3);
  expect(list()).toHaveTextContent('timed out');
});

test('Clear logs empties the list and the detail pane', () => {
  fireEvent.click(screen.getByRole('button', { name: 'Clear logs' }));

  expect(rows()).toHaveLength(0);
  expect(list()).toHaveTextContent('No logs yet');
  expect(detail()).not.toHaveTextContent('fetchOrders');
  expect(state().debugger.logs).toEqual([]);
});

// UC-07: the source line under each message is cut with an ellipsis, so hovering it shows all of it.
test('a log row shows its full source line on hover', () => {
  const source = list().querySelector('.runtime-debugger__row-source');
  expect(source).toHaveTextContent('fetchOrders');
  expect(source).toHaveAttribute('title', source.textContent);
});

// UC-23/UC-24: the search box says what it searches, and its placeholder is its name.
test('the search box is named "Search logs", like its placeholder', () => {
  expect(screen.getByRole('textbox', { name: 'Search logs' })).toHaveAttribute('placeholder', 'Search logs');
});

// The link opens the place the log names, wherever it is: here, a field of a component on another page.
test("a log's link goes to the field it names, on another page", async () => {
  act(() => {
    state().setPages(
      state().modules.canvas.pages.map((page) =>
        page.id === 'page-2' ? { ...page, components: { c9: componentDefinition('c9', 'text9', 'Text') } } : page
      ),
      'canvas'
    );
    state().debugger.log({
      logLevel: 'error',
      type: 'component',
      key: 'text9 - Text',
      message: 'Expected a string',
      source: { kind: 'component', componentId: 'c9', fieldPath: ['properties', 'text'] },
    });
  });

  // Navigation waits on page switches and on editors that aren't mounted here; let it all settle.
  jest.useFakeTimers();
  try {
    fireEvent.click(within(detail()).getByRole('button', { name: /Go to property/ }));
    await act(() => jest.advanceTimersByTimeAsync(5000));
  } finally {
    jest.useRealTimers();
  }

  expect(state().getCurrentPageId('canvas')).toBe('page-2');
  expect(state().selectedComponents).toEqual(['c9']);
});

test('a log whose query was deleted offers no link', () => {
  act(() => {
    state().debugger.log({ ...query('error', 'deletedQuery', 'boom'), source: { kind: 'query', queryId: 'gone' } });
  });

  expect(within(detail()).queryByRole('button', { name: /Open query/ })).not.toBeInTheDocument();
});

// The store keeps (and freezes) the object it is given: a fresh one per test.
const crash = () => ({
  logLevel: 'error',
  type: 'Custom Log',
  key: '[React builder] Crashed in <OrdersTable>',
  description: 'rows is undefined',
  source: { kind: 'code', path: 'frontend/src/App/OrdersTable.tsx', line: 42, column: 7 },
});

test("a Code mode log's link opens its file and line while Code mode can open code", () => {
  const opener = jest.fn();
  const unregister = registerCodeOpener(opener);
  try {
    act(() => state().debugger.log(crash()));
    fireEvent.click(within(detail()).getByRole('button', { name: /Open OrdersTable\.tsx:42/ }));
  } finally {
    unregister();
  }

  expect(opener).toHaveBeenCalledWith({ path: 'frontend/src/App/OrdersTable.tsx', line: 42, column: 7 });
});

test('a Code mode log offers no link where code cannot be opened', () => {
  act(() => state().debugger.log(crash()));

  expect(within(detail()).queryByRole('button', { name: /Open OrdersTable/ })).not.toBeInTheDocument();
});

describe('repeats', () => {
  const tick = () => ({ logLevel: 'error', type: 'query', key: 'pollOrders', message: 'rate limited' });

  test('the same log logged again is one row with a count, and its details say how often and since when', () => {
    act(() => {
      state().debugger.log(tick());
      state().debugger.log(tick());
      state().debugger.log(tick());
    });

    const repeated = within(list()).getAllByRole('button', { name: /rate limited/ });
    expect(repeated).toHaveLength(1);
    expect(repeated[0]).toHaveTextContent('×3');
    expect(rows()).toHaveLength(3);

    fireEvent.click(repeated[0]);
    expect(detail()).toHaveTextContent('Happened3 times');
    expect(detail()).toHaveTextContent('First');
  });

  test('a row logged once shows no count', () => {
    expect(list()).not.toHaveTextContent('×');
  });

  test('the selected row stays selected when a repeat of another log arrives', () => {
    act(() => state().debugger.log(tick()));
    fireEvent.click(within(list()).getByRole('button', { name: /Completed/ }));
    act(() => state().debugger.log(tick()));

    expect(detail()).toHaveTextContent('fetchUsers');
    expect(within(list()).getByRole('button', { name: /rate limited/ })).toHaveTextContent('×2');
  });
});
