import React from 'react';
import { act, fireEvent, render, screen } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { CodeEditorDocumentContext } from '../../codeEditorDocument';
import { CodeHinterContext } from '@/AppBuilder/CodeBuilder/CodeHinterContext';
import { PreviewBox } from '../../PreviewBox';
import { PreviewButtons } from '../../PreviewButtons';

beforeEach(() => seedApp({}));

const setup = (props) =>
  render(<PreviewBox compact setErrorStateActive={() => {}} setErrorMessage={() => {}} {...props} />);

test('a rule error leads the preview and keeps the raw evaluation message available', async () => {
  setup({
    currentValue: '{{components.buton1.value}}',
    ruleDiagnostics: [
      {
        ruleId: 'unknown-component',
        level: 'error',
        from: 13,
        to: 19,
        message: 'No component is named buton1',
        help: 'Did you mean button1?',
      },
    ],
  });
  expect(screen.getByText('No component is named buton1')).toBeInTheDocument();
  expect(screen.getByText('Did you mean button1?')).toBeInTheDocument();
  const details = await screen.findByText('What the app said');
  expect(details.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(details);
  expect(details.closest('details')).toHaveAttribute('open');
});

test('resolves a query parameter and masks secret paths with spaces or brackets', async () => {
  render(
    <CodeHinterContext.Provider value={{ queryId: 'query', parameters: { filter: 'open' } }}>
      <PreviewBox
        compact
        currentValue="{{ parameters.filter }}"
        setErrorStateActive={() => {}}
        setErrorMessage={() => {}}
      />
      <PreviewBox
        compact
        currentValue="{{ secrets['API_KEY'] }}"
        setErrorStateActive={() => {}}
        setErrorMessage={() => {}}
      />
    </CodeHinterContext.Provider>
  );
  expect(await screen.findByText('open')).toBeInTheDocument();
  expect(screen.getByText('••••')).toBeInTheDocument();
  expect(screen.queryByText('What the app said')).not.toBeInTheDocument();
  expect(useStore.getState().getResolvedState()).not.toHaveProperty('secrets');
});

test('uses the confirmation setting at click time and runs only after confirmation', async () => {
  const run = jest.fn();
  let nativeConfirmation = true;
  render(
    <PreviewButtons
      primary={{
        label: 'Run getOrders',
        confirmation: () => (nativeConfirmation ? undefined : 'Run getOrders now?'),
        run,
      }}
    />
  );
  nativeConfirmation = false;
  fireEvent.click(screen.getByRole('button', { name: 'Run getOrders' }));
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByText('Run getOrders now?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Run getOrders' }));
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(run).toHaveBeenCalledTimes(1);
});

test('reports the expected type without showing the old Expected and Current panels', async () => {
  setup({ currentValue: '{{"hello"}}', validationSchema: { schema: { type: 'number' }, defaultValue: 0 } });
  expect(await screen.findByText('This field needs a number')).toBeInTheDocument();
  expect(screen.getByText('This gives text.')).toBeInTheDocument();
  expect(screen.queryByText('Expected')).not.toBeInTheDocument();
  expect(screen.queryByText('Current')).not.toBeInTheDocument();
});

// Break this catches: the preview describes the original binding text as the failed value.
test('an empty result in a text field keeps its actual type in the preview', async () => {
  setup({
    currentValue: '{{ page.missing }}',
    validationSchema: { schema: { type: 'string' }, defaultValue: 'Button' },
  });
  expect(await screen.findByText('This field needs text')).toBeInTheDocument();
  expect(screen.getByText('This gives an empty value.')).toBeInTheDocument();
});

// Break this catches: the preview card never offers to run a query that has not run, or keeps offering it after.
test('offers to run a query that has not run yet, until it has', async () => {
  const store = useStore.getState();
  store.dataQuery.setQueries([{ id: 'orders', name: 'getOrders', kind: 'runjs', options: {}, data_source_id: null }]);
  store.setQueryMapping();
  store.initialiseResolvedQuery(['orders']);
  setup({ currentValue: '{{queries.getOrders.data}}' });
  expect(await screen.findByRole('button', { name: 'Run getOrders' })).toBeInTheDocument();
  act(() => useStore.getState().markQueryRun('orders'));
  expect(screen.queryByRole('button', { name: 'Run getOrders' })).not.toBeInTheDocument();
  // Break this catches: the card keeps showing the value from before the query finished.
  act(() => useStore.getState().setResolvedQuery('orders', { isLoading: false, data: 'Pune' }));
  expect(await screen.findByText('Pune')).toBeInTheDocument();
});

const unknownComponent = {
  ruleId: 'unknown-component',
  level: 'error',
  from: 13,
  to: 19,
  message: 'No component is named buton1',
  help: 'Did you mean button1?',
};

// Break this catches: optional chaining hides the typo behind a calm "empty", or a healthy field grows a message band.
test('leads with the rule message even when the expression evaluates, and stays calm without a diagnostic', async () => {
  seedApp({ button: componentDefinition('button', 'button1', 'Button') });
  act(() => useStore.getState().setExposedValues('button', 'components', { buttonText: 'Save' }));
  const { unmount } = setup({ currentValue: '{{components.buton1?.value}}', ruleDiagnostics: [unknownComponent] });
  expect(screen.getByRole('status')).toHaveTextContent('No component is named buton1');
  expect(screen.queryByText('empty')).not.toBeInTheDocument();
  unmount();
  setup({ currentValue: '{{components.button1.buttonText}}' });
  expect(await screen.findByText('Save')).toBeInTheDocument();
  expect(screen.getByText('Text')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

// Break this catches: Open in Inspector goes missing from a healthy field, opens the wrong node, or shows in the
// new-tab editor where there is no Inspector to open.
test('opens the first reference in the Inspector from the calm card, in the main document only', async () => {
  seedApp({ button: componentDefinition('button', 'button1', 'Button') });
  act(() => useStore.getState().setExposedValues('button', 'components', { buttonText: 'Save' }));
  const { unmount } = setup({ currentValue: 'Label {{components.button1.buttonText}}' });
  fireEvent.click(await screen.findByRole('button', { name: 'Open in Inspector' }));
  expect(useStore.getState().selectedNodePath).toBe('components.button1.buttonText');
  expect(useStore.getState().queryPanel.runtimePanelTab).toBe('inspect');
  unmount();
  render(
    <CodeEditorDocumentContext.Provider value={document.implementation.createHTMLDocument()}>
      <PreviewBox
        compact
        currentValue="{{components.button1.buttonText}}"
        setErrorStateActive={() => {}}
        setErrorMessage={() => {}}
      />
    </CodeEditorDocumentContext.Provider>
  );
  expect(await screen.findByText('Save')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Open in Inspector' })).not.toBeInTheDocument();
});

// Break this catches: Auto-fix is offered on a healthy field or next to a Warning, where there is nothing to fix.
test('offers the secondary Auto-fix on an Error only', async () => {
  const secondaryAction = <button type="button">Auto-fix</button>;
  const { unmount } = setup({
    currentValue: '{{components.buton1.value}}',
    ruleDiagnostics: [unknownComponent],
    secondaryAction,
  });
  expect(screen.getByRole('button', { name: 'Auto-fix' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Open in Inspector' })).not.toBeInTheDocument();
  unmount();
  const warning = { ...unknownComponent, ruleId: 'unknown-property', level: 'warning', message: 'page has no nme' };
  const second = setup({ currentValue: '{{page.nme}}', ruleDiagnostics: [warning], secondaryAction });
  expect(screen.getByRole('status')).toHaveTextContent('page has no nme');
  expect(screen.queryByRole('button', { name: 'Auto-fix' })).not.toBeInTheDocument();
  // A Warning keeps the value under its message.
  expect(screen.getByText('Gives').parentElement).toHaveTextContent('Givesempty');
  second.unmount();
  setup({ currentValue: '{{1 + 1}}', secondaryAction });
  expect(await screen.findByText('2')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Auto-fix' })).not.toBeInTheDocument();
});
