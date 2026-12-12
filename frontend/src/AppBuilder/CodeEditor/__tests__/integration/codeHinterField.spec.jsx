import React from 'react';
import { closeCompletion, completionStatus, startCompletion } from '@codemirror/autocomplete';
import { forceLinting } from '@codemirror/lint';
import { Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { act, cleanup, render, screen, userEvent, waitFor, within } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import CodeHinter from '../../CodeHinter';

let controls;

beforeEach(() => {
  controls = createAppBuilderControls();
  controls.geometry.textRange();
  controls.observers.install();
  seedApp({ button: componentDefinition('button', 'button1', 'Button') });
  useStore.getState().setExposedValues('button', 'components', { value: 'Ready' });
});

afterEach(() => {
  cleanup();
  controls.restore();
});

async function renderField(initialValue, props = {}) {
  const result = render(
    <CodeHinter
      type="basic"
      initialValue={initialValue}
      componentId="button"
      componentName="button1"
      paramName="label"
      onChange={jest.fn()}
      usePortalEditor={false}
      {...props}
    />
  );
  const view = await waitFor(() => {
    const editor = result.container.querySelector('.cm-editor');
    const view = editor && EditorView.findFromDOM(editor);
    expect(view).toBeTruthy();
    return view;
  });
  act(() => view.focus());
  return view;
}

test('shows a rule error with a preview disabled and lets the builder fix it in the field', async () => {
  const view = await renderField('{{components.button1.value}}', { enablePreview: false });
  expect(screen.queryByRole('region', { name: 'Field preview' })).not.toBeInTheDocument();

  const text = '{{components.buton1.value}}';
  await act(async () => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
      annotations: Transaction.userEvent.of('input'),
    });
    forceLinting(view);
  });

  expect(await screen.findByText('No component is named buton1')).toBeInTheDocument();
  expect(view.dom.querySelector('.cm-lintRange-error')).toHaveTextContent('buton1');
  expect(view.dom.closest('.single-line-codehinter-input')).toHaveClass('border-danger');
  await userEvent.click(screen.getByRole('button', { name: 'Change to button1' }));

  await waitFor(() => expect(view.state.doc.toString()).toBe('{{components.button1.value}}'));
  expect(view.hasFocus).toBe(true);
  await waitFor(() => expect(view.dom.closest('.single-line-codehinter-input')).not.toHaveClass('border-danger'));
  expect(screen.queryByRole('region', { name: 'Field preview' })).not.toBeInTheDocument();
});

test('hides the value preview while suggestions are visible and restores it when they close', async () => {
  const text = '{{components.button1.value}}';
  const view = await renderField(text);
  const preview = await screen.findByRole('region', { name: 'Field preview' });
  expect(within(preview).getByText('Ready')).toBeInTheDocument();

  act(() => {
    const anchor = text.indexOf('button1');
    view.dispatch({ selection: { anchor } });
    startCompletion(view);
  });

  await waitFor(() => expect(completionStatus(view.state)).toBe('active'));
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Field preview' })).not.toBeInTheDocument());

  act(() => closeCompletion(view));
  const restored = await screen.findByRole('region', { name: 'Field preview' });
  expect(within(restored).getByText('Ready')).toBeInTheDocument();
});
