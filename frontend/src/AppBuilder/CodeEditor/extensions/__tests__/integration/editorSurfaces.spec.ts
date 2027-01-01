import { CompletionContext, autocompletion, currentCompletions, startCompletion } from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { waitFor } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { getAutocompletion } from '../../../autocompleteExtensionConfig';
import { argumentTooltip } from '../../argumentHints';
import { buildFieldContext } from '../../fieldContext';
import { hoverAt } from '../../hoverCard';
import { runRules } from '../../runRules';
import { codeHinterCompletionSource, suggestionChrome, suggestionOptions } from '../../suggestions';

beforeEach(() => {
  seedApp({
    button: componentDefinition('button', 'button1', 'Button'),
    table: componentDefinition('table', 'table1', 'Table'),
    transactions: componentDefinition('transactions', 'transactions1', 'Text'),
  });
  const store = useStore.getState();
  store.dataQuery.setQueries([{ id: 'orders', name: 'getOrders', kind: 'restapi', options: {}, data_source_id: null }]);
  store.setQueryMapping();
  store.initialiseResolvedQuery(['orders']);
  store.setResolvedQuery('orders', { data: [{ id: 1 }] });
  store.setExposedValues('table', 'components', { selectedRow: { address: { city: 'Pune' } }, data: [1, 2] });
});

async function options(text: string, mode: 'binding' | 'code', lang = 'javascript') {
  const state = EditorState.create({ doc: text });
  const pos = mode === 'binding' ? text.indexOf('}}') : text.length;
  const source = codeHinterCompletionSource(() => buildFieldContext({ mode, lang }), document);
  const result = await source(new CompletionContext(state, pos < 0 ? text.length : pos, true));
  return result?.options.map(({ label }) => label) ?? [];
}

test('offers namespaces, deep paths and list entries inside bindings, including SQL bindings', async () => {
  expect(await options('{{}}', 'binding')).toEqual([
    'components',
    'queries',
    'variables',
    'page',
    'globals',
    'constants',
  ]);
  expect(await options('{{components.table1.selectedRow.address.}}', 'binding')).toEqual(['city']);
  expect(await options('{{queries.getOrders.data[0].}}', 'binding')).toEqual(['id']);
  expect(await options('{{components.}}', 'binding')).toContain('transactions1');
  expect(await options('{{queries.getOrders.}}', 'binding')).not.toContain('run');
  expect(await options('select ', 'binding', 'sql')).toEqual([]);
  expect(await options('select {{queries.}}', 'binding', 'sql')).toContain('getOrders');
});

// Break this catches: picking a list item writes a quoted key, `data["0"]`, in place of an index.
test('inserts a list index without quotes', async () => {
  const text = '{{components.table1.data.}}';
  const state = EditorState.create({ doc: text });
  const field = () => buildFieldContext({ mode: 'binding', lang: 'javascript' });
  const result = await codeHinterCompletionSource(
    field,
    document
  )(new CompletionContext(state, text.indexOf('}}'), true));
  const first = result?.options.find(({ label }) => label === '0');
  const view = new EditorView({ state });
  try {
    if (first && typeof first.apply === 'function') first.apply(view, first, text.indexOf('}}'), text.indexOf('}}'));
    expect(view.state.doc.toString()).toBe('{{components.table1.data[0]}}');
  } finally {
    view.destroy();
  }
});

test('offers JavaScript actions and chooses methods from the value under the cursor', async () => {
  expect(await options('actions.', 'code')).toEqual(expect.arrayContaining(['getVariable', 'getPageVariable']));
  expect(await options('actions.', 'code')).not.toContain('abortQuery');
  expect(await options('components.button1.', 'code')).toContain('setText');
  expect(await options('{{components.table1.data.}}', 'binding')).toContain('map');
  expect(await options('{{components.table1.selectedRow.address.city.}}', 'binding')).not.toContain('map');
  expect(await options('{{components.table1.selectedRow.address.city.}}', 'binding')).toContain('toUpperCase');
});

test('shows the argument under the cursor and renders it in the editor document', () => {
  const text = "actions.showAlert('success',";
  const state = EditorState.create({ doc: text, selection: { anchor: text.length }, extensions: javascript() });
  const view = new EditorView({ state });
  try {
    const context = buildFieldContext({ mode: 'code', lang: 'javascript' });
    const tooltip = argumentTooltip(state, context);
    expect(tooltip?.above).toBe(true);
    const dom = tooltip?.create(view).dom;
    expect(dom?.textContent).toContain('showAlert(alertType, message)');
    expect(dom?.querySelector('strong')?.textContent).toBe('message');
    expect(dom?.ownerDocument).toBe(view.dom.ownerDocument);
  } finally {
    view.destroy();
  }
});

test('targets the individual array index in the hover card', () => {
  const text = '{{queries.getOrders.data[0].id}}';
  const view = new EditorView({ doc: text });
  try {
    const tooltip = hoverAt(view, text.indexOf('[0]'), buildFieldContext({ mode: 'binding' }));
    expect(tooltip).toMatchObject({ pos: text.indexOf('[0]'), end: text.indexOf('[0]') + 3, above: false });
  } finally {
    view.destroy();
  }
});

test('checks a field within a frame on an app with 300 components and 50 queries', () => {
  const components = Object.fromEntries(
    Array.from({ length: 300 }, (_, index) => {
      const name = 'button' + index;
      return [name, componentDefinition(name, name, 'Button')];
    })
  );
  seedApp(components);
  const store = useStore.getState();
  store.dataQuery.setQueries(
    Array.from({ length: 50 }, (_, index) => ({
      id: 'query-id-' + index,
      name: 'query' + index,
      kind: 'runjs',
      options: {},
    }))
  );
  store.setQueryMapping();
  const text = '{{components.buton1.value}} {{queries.query2.data}} {{components.button299}}';
  const times = Array.from({ length: 20 }, () => {
    const start = performance.now();
    const diagnostics = runRules(text, buildFieldContext({ mode: 'binding', lang: 'javascript' }));
    const elapsed = performance.now() - start;
    expect(diagnostics.map(({ ruleId }) => ruleId)).toEqual(['unknown-component']);
    return elapsed;
  });
  const median = times.sort((a, b) => a - b)[10];
  expect(median).toBeLessThan(16);

  store.initSuggestions();
  const field = () => buildFieldContext({ mode: 'binding', lang: 'javascript' });
  const source = codeHinterCompletionSource(field);
  const measure = (read: () => unknown) => {
    const timings = Array.from({ length: 20 }, () => {
      const start = performance.now();
      read();
      return performance.now() - start;
    });
    return timings.sort((a, b) => a - b)[10].toFixed(2);
  };
  const samples = ['{{}}', '{{comp}}'].map((input) => {
    const state = EditorState.create({ doc: input });
    const context = new CompletionContext(state, input.length - 2, true);
    return {
      input,
      previous: measure(() => getAutocompletion(input, undefined, store.getSuggestions(), 1, input)),
      current: measure(() => source(context)),
    };
  });
  console.info('CodeHinter median milliseconds', { diagnostics: median.toFixed(2), suggestions: samples });
  // Break this catches: opening the list on a large app takes longer than a frame.
  for (const { current } of samples) expect(Number(current)).toBeLessThan(16);
});

test('uses the editor matcher and inserts the matched component path', async () => {
  const controls = createAppBuilderControls();
  controls.geometry.textRange();
  const field = () => buildFieldContext({ mode: 'binding', lang: 'javascript' });
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: '{{btn}}',
      selection: { anchor: 5 },
      extensions: [
        autocompletion({ override: [codeHinterCompletionSource(field)], ...suggestionOptions(field) }),
        suggestionChrome(field),
      ],
    }),
  });
  try {
    view.focus();
    startCompletion(view);
    await waitFor(() => expect(currentCompletions(view.state).map(({ label }) => label)).toContain('button1'));
    expect(document.querySelector('.codehinter-suggestion-header')?.textContent).toBe('Everything in this app');
    const completion = currentCompletions(view.state).find(({ label }) => label === 'button1');
    if (completion && typeof completion.apply === 'function') completion.apply(view, completion, 2, 5);
    expect(view.state.doc.toString()).toBe('{{components.button1.}}');

    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '{{bn}}' }, selection: { anchor: 4 } });
    startCompletion(view);
    await waitFor(() => expect(document.body).toHaveTextContent('Nothing here matches bn'));
    expect(currentCompletions(view.state)).toEqual([]);
  } finally {
    view.destroy();
    view.dom.remove();
    controls.restore();
  }
});
