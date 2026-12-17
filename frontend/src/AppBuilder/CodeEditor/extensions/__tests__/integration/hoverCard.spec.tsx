import { autocompletion, completionStatus, startCompletion } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { act, waitFor } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { buildFieldContext, type FieldInput } from '../../fieldContext';
import { hoverAt } from '../../hoverCard';
import { walkReferences } from '../../references';
import { inspectorPathFor } from '../../runtimeValues';
import { codeHinterCompletionSource } from '../../suggestions';

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

beforeEach(() => {
  seedApp({
    button: componentDefinition('button', 'button1', 'Button'),
    table: componentDefinition('table', 'table1', 'Table'),
  });
  const store = useStore.getState();
  store.dataQuery.setQueries([{ id: 'orders', name: 'getOrders', kind: 'runjs', options: {}, data_source_id: null }]);
  store.setQueryMapping();
  store.initialiseResolvedQuery(['orders']);
  store.setExposedValues('table', 'components', { selectedRow: { id: 7, city: 'Pune' } });
});

async function card(text: string, word: string, input: FieldInput) {
  const view = new EditorView({ doc: text });
  views.push(view);
  const tooltip = hoverAt(view, text.indexOf(word), buildFieldContext(input));
  let dom: HTMLElement | undefined;
  await act(async () => {
    dom = tooltip?.create(view).dom;
  });
  return dom;
}
const buttons = (dom?: HTMLElement) =>
  Array.from(dom?.querySelectorAll('button') ?? []).map((item) => item.textContent);

// Break this catches: hovering a secret prints its value, or offers to open it in the Inspector.
test('masks a secret and offers no Inspector link for it', async () => {
  const dom = await card('{{secrets.API_KEY}}', 'API_KEY', { mode: 'binding', queryId: 'orders' });
  expect(dom).toHaveTextContent('••••');
  expect(buttons(dom)).toEqual([]);
});

// Break this catches: an action hovers as a value, or a namespace says nothing about what it holds.
test('describes an action by what it takes and a namespace by what it holds', async () => {
  const action = await card("components.button1.setText('x')", 'setText', { mode: 'code', lang: 'javascript' });
  expect(action).toHaveTextContent('setText(text)');
  expect(action?.querySelector('.codehinter-card-head')).toHaveTextContent('setTextAction');
  expect(action?.querySelector('.codehinter-mark')).toHaveClass('codehinter-mark-action');
  expect(buttons(action)).not.toContain('Open in Inspector');
  const namespace = await card('{{components.table1.selectedRow}}', 'components', { mode: 'binding' });
  expect(namespace).toHaveTextContent('Components on this page');
});

// Break this catches: an object's card dumps nothing, or its Inspector link opens the whole reference, not the word.
test('lists the keys of an object and opens that exact path in the Inspector', async () => {
  const dom = await card('{{components.table1.selectedRow.city}}', 'selectedRow', { mode: 'binding' });
  expect(dom).toHaveTextContent('city');
  expect(dom).toHaveTextContent('Pune');
  act(() => dom?.querySelector<HTMLButtonElement>('.codehinter-inspector-link')?.click());
  expect(useStore.getState().queryPanel.runtimePanelTab).toBe('inspect');
  expect(useStore.getState().selectedNodePath).toBe('components.table1.selectedRow');
});

// Break this catches: a script's own variable gets a card as if it were app state.
test('gives a local variable no card', () => {
  const text = 'const row = 1;\nreturn row + components.table1.selectedRow.id;';
  const view = new EditorView({ doc: text });
  views.push(view);
  const context = buildFieldContext({ mode: 'code', lang: 'javascript' });
  expect(hoverAt(view, text.lastIndexOf('row +'), context)).toBeNull();
  expect(hoverAt(view, text.indexOf('table1'), context)).not.toBeNull();
});

// Break this catches: the hover card and the suggestion list open on top of each other.
test('shows no card while the suggestion list is open', async () => {
  const controls = createAppBuilderControls();
  controls.geometry.textRange();
  const text = '{{components.table1.}}';
  const field = () => buildFieldContext({ mode: 'binding' });
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: text,
      selection: { anchor: text.indexOf('}}') },
      extensions: autocompletion({ override: [codeHinterCompletionSource(field)] }),
    }),
  });
  try {
    expect(hoverAt(view, text.indexOf('table1'), field())).not.toBeNull();
    view.focus();
    startCompletion(view);
    await waitFor(() => expect(completionStatus(view.state)).toBe('active'));
    expect(hoverAt(view, text.indexOf('table1'), field())).toBeNull();
  } finally {
    view.destroy();
    view.dom.remove();
    controls.restore();
  }
});

// Break this catches: a query that has not run hovers as plain "empty", with no reason and no way to run it.
test('carries the Note and the Run button for a query that has not run', async () => {
  const dom = await card('{{queries.getOrders.data}}', 'getOrders', { mode: 'binding' });
  expect(dom).toHaveTextContent("Hasn't run yet");
  expect(buttons(dom)).toContain('Run getOrders');
  act(() => useStore.getState().markQueryRun('orders'));
  const after = await card('{{queries.getOrders.data}}', 'getOrders', { mode: 'binding' });
  expect(buttons(after)).not.toContain('Run getOrders');
});

// Break this catches: Open in Inspector appears in the new-tab editor, where the Inspector is not on screen, or for
// the React builder's `app` component, which the Inspector does not list.
test('offers no Inspector path outside the main document or for the React builder app component', () => {
  const [reference] = walkReferences('{{components.app.value}}', 'binding');
  const context = buildFieldContext({ mode: 'binding' });
  expect(inspectorPathFor(reference, context, document)).toBe('components.app.value');
  expect(inspectorPathFor(reference, context, document.implementation.createHTMLDocument())).toBeUndefined();
  expect(inspectorPathFor(reference, { ...context, buildMode: 'code' }, document)).toBeUndefined();
});
