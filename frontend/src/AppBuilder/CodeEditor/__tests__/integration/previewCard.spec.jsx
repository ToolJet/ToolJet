import React from 'react';
import { fireEvent, render, screen } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { seedApp } from '@/test/app-builder/seed';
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
