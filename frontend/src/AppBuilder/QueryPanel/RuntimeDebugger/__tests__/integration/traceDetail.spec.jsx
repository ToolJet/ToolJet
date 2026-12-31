/**
 * A click's trace in the bottom-panel Debugger: one row named for what started it, and details listing each step with
 * its outcome and reason, a warning on a step that ran after an earlier query failed (with how to stop it), and the
 * values the click changed. Traces have a filter of their own, and searching a step's name finds its trace.
 */
import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import RuntimeDebugger from '@/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger';
import { formatTraceText } from '@/AppBuilder/QueryPanel/RuntimeDebugger/traceView';
import { seedApp, componentDefinition, drainExposedValueBatch } from '@/test/app-builder';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render } from '@/test/test-utils';

const controls = createAppBuilderControls();
const state = () => useStore.getState();
const list = () => screen.getByRole('list', { name: 'Logs' });
const detail = () => screen.getByRole('region', { name: 'Selected log' });
const rows = () => within(list()).queryAllByRole('button');

const handler = (id, index, event) => ({
  id,
  index,
  sourceId: 'c1',
  target: 'component',
  event: { eventId: 'onClick', ...event },
});

let consoleSpy;
beforeEach(async () => {
  controls.observers.install();
  consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  seedApp({ c1: componentDefinition('c1', 'button1', 'Button') });
  await act(async () => {
    state().setEditorLoading(false, 'canvas');
    state().setCurrentMode('edit', 'canvas');
    state().dataQuery.setQueries(
      [
        { id: 'q1', name: 'validateForm', kind: 'runjs', options: { code: 'return [1];' } },
        { id: 'q2', name: 'updateStock', kind: 'runjs', options: { code: "throw new Error('server 500');" } },
      ],
      'canvas'
    );
    state().setQueryMapping('canvas');
    state().eventsSlice.setEvents(
      [
        handler('e1', 0, { actionId: 'run-query', queryId: 'q1', queryName: 'validateForm' }),
        handler('e2', 1, { actionId: 'run-query', queryId: 'q2', queryName: 'updateStock', runOnlyIf: '{{2 > 1}}' }),
        handler('e3', 2, { actionId: 'set-custom-variable', key: 'saved', value: 'yes' }),
      ],
      'canvas'
    );
    state().debugger.clear();
    state().debugger.log({ logLevel: 'error', type: 'query', key: 'otherQuery', message: 'unrelated' });
    await state().eventsSlice.fireEvent('onClick', 'c1', 'canvas', {}, {});
  });
  await waitFor(() => expect(state().debugger.logs.find((log) => log.type === 'trace')?.trace.status).toBe('done'));
  render(<RuntimeDebugger darkMode={false} onClose={() => {}} />);
});

afterEach(() => {
  consoleSpy.mockRestore();
  drainExposedValueBatch();
  controls.restore();
});

const openTrace = () => fireEvent.click(within(list()).getByRole('button', { name: /button1 clicked/ }));

test('the click is one row, named for what started it and how it went', () => {
  const row = within(list()).getByRole('button', { name: /button1 clicked/ });
  expect(row).toHaveTextContent('Trace · 3 steps · 1 failed · 1 warning');
});

test('its details list each step with its outcome and reason', () => {
  openTrace();

  const steps = detail().querySelectorAll('[data-cy="debugger-trace-step"]');
  expect(steps).toHaveLength(3);
  expect(steps[0]).toHaveTextContent('Run query validateForm');
  expect(steps[0]).toHaveTextContent('1 row');
  expect(steps[1]).toHaveTextContent('Run query updateStock');
  expect(steps[1]).toHaveTextContent('failed: server 500');
  expect(steps[2]).toHaveTextContent('Set variable saved');
  expect(steps[2]).toHaveTextContent('Ran even though step 2 failed');
});

test('a step whose "Run only if" was true says so under its outcome; one without a condition says nothing', () => {
  openTrace();

  const steps = detail().querySelectorAll('[data-cy="debugger-trace-step"]');
  expect(steps[1]).toHaveTextContent('failed: server 500');
  expect(steps[1]).toHaveTextContent('"Run only if" was true: 2 > 1 → true');
  expect(steps[0]).not.toHaveTextContent('Run only if');
});

test('copying the trace includes the condition', () => {
  const { trace } = state().debugger.logs.find((log) => log.type === 'trace');

  expect(formatTraceText(trace, 'button1 clicked')).toMatch(/updateStock.*"Run only if" was true: 2 > 1 → true/);
});

test('"How to stop this" says how to get the intended result', () => {
  openTrace();

  fireEvent.click(within(detail()).getByRole('button', { name: 'How to stop this' }));

  expect(detail().querySelector('[data-cy="debugger-trace-fix"]')).toHaveTextContent(
    "move the steps after step 2 into updateStock's On success event"
  );
});

test('the details end with the values the click changed', () => {
  openTrace();

  const changes = detail().querySelector('[data-cy="debugger-trace-changes"]');
  expect(changes).toHaveTextContent('variables.saved');
  expect(changes).toHaveTextContent("undefined → 'yes'");
});

test('the Traces filter shows only traces', () => {
  expect(rows().length).toBeGreaterThan(1);

  fireEvent.click(screen.getByRole('tab', { name: /Traces/ }));

  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toHaveTextContent('button1 clicked');
});

test('a trace picked while it runs stays picked as its steps land', async () => {
  let running;
  await act(async () => {
    running = state().debugger.startTrace({ kind: 'pageLoad', title: 'Page "Home" opened' }, 'canvas');
    state().debugger.holdTrace(running);
    state().debugger.beginTraceStep(running, { label: 'Run query getUser', status: 'ok' });
  });
  fireEvent.click(within(list()).getByRole('button', { name: /Page "Home" opened/ }));

  await act(async () => {
    // The query's own entry lands first, so the newest row is no longer the trace.
    state().debugger.log({ logLevel: 'success', type: 'query', key: 'getUser', message: 'Query ran' });
    state().debugger.beginTraceStep(running, { label: 'Run query getOrders', status: 'ok' });
  });

  expect(detail()).toHaveTextContent('Run query getOrders');
});

test("searching a step's name finds its trace", () => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Search logs' }), { target: { value: 'updateStock' } });

  expect(within(list()).getByRole('button', { name: /button1 clicked/ })).toBeInTheDocument();
});

describe("a step's Debugger entry", () => {
  const steps = () => detail().querySelectorAll('[data-cy="debugger-trace-step"]');
  const logButton = (step) => within(step).queryByRole('button', { name: 'Log' });

  test('"Log" under a step opens the entry it made, clearing a filter that hides it', () => {
    fireEvent.click(screen.getByRole('tab', { name: /Traces/ }));
    openTrace();

    fireEvent.click(logButton(steps()[1]));

    expect(screen.getByRole('tab', { name: /All/ })).toHaveAttribute('aria-selected', 'true');
    expect(detail()).toHaveTextContent('server 500');
    expect(detail()).not.toHaveTextContent('Steps');
    expect(within(list()).getByRole('button', { name: /server 500/ })).toHaveClass('is-selected');
  });

  test('a step that made no entry has no "Log", only its places', () => {
    openTrace();

    expect(logButton(steps()[0])).toBeInTheDocument();
    expect(logButton(steps()[2])).toBeNull();
    expect(within(steps()[2]).getByRole('button', { name: 'Action' })).toHaveAttribute('title', 'Open action');
  });

  test('the entry says which trace and step made it, and opens that trace', () => {
    fireEvent.click(within(list()).getByRole('button', { name: /server 500/ }));

    const back = within(detail()).getByRole('button', { name: 'button1 clicked · step 2' });
    fireEvent.click(back);

    expect(detail()).toHaveTextContent('Steps');
    expect(within(list()).getByRole('button', { name: /button1 clicked/ })).toHaveClass('is-selected');
  });

  test('an entry made outside a trace names none', () => {
    fireEvent.click(within(list()).getByRole('button', { name: /unrelated/ }));

    expect(detail().querySelector('[data-cy="debugger-log-trace"]')).toBeNull();
  });
});

describe('a step still running', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('counts how long it has been running, until it ends', async () => {
    let trace, step;
    act(() => {
      trace = state().debugger.startTrace({ kind: 'query', title: 'parent · Run' }, 'canvas');
      state().debugger.beginTraceStep(trace, { label: 'Run query done', status: 'ok' });
      step = state().debugger.beginTraceStep(trace, { label: 'Run query stuck' });
    });
    fireEvent.click(within(list()).getByRole('button', { name: /parent · Run/ }));
    const steps = () => detail().querySelectorAll('[data-cy="debugger-trace-step"]');
    expect(steps()[1]).toHaveTextContent('running · 0 s');

    act(() => jest.advanceTimersByTime(42000));
    expect(steps()[1]).toHaveTextContent('running · 42 s');
    expect(detail()).toHaveTextContent('Still running · 42 s');
    expect(steps()[0]).not.toHaveTextContent('running');

    act(() => jest.advanceTimersByTime(23000));
    expect(steps()[1]).toHaveTextContent('running · 1 min 5 s');

    act(() => state().debugger.updateTraceStep(step, { status: 'ok' }));
    expect(steps()[1]).toHaveTextContent('65 s');
    expect(detail()).not.toHaveTextContent('running');
    // Nothing keeps ticking once no step runs.
    expect(jest.getTimerCount()).toBe(0);
  });
});

test('steps still to come say they have not started, and that they did not run when the query before them fails', () => {
  let trace, step;
  act(() => {
    trace = state().debugger.startTrace({ kind: 'query', title: 'parent · Run' }, 'canvas');
    step = state().debugger.beginTraceStep(trace, { label: 'Run query one' });
    state().debugger.planTraceSteps({ ...trace, parentStepId: step.stepId }, [
      { label: 'Run query two', via: 'On success', query: { kind: 'query', queryId: 'q2' } },
    ]);
  });
  fireEvent.click(within(list()).getByRole('button', { name: /parent · Run/ }));
  const steps = () => detail().querySelectorAll('[data-cy="debugger-trace-step"]');
  expect(steps()[1]).toHaveTextContent('On success');
  expect(steps()[1]).toHaveTextContent('Run query two');
  expect(steps()[1]).toHaveTextContent('not started');

  act(() => state().debugger.updateTraceStep(step, { status: 'failed', reason: 'nope' }));
  expect(steps()[1]).toHaveTextContent("didn't run");
  expect(steps()[1]).not.toHaveTextContent('not started');
});
