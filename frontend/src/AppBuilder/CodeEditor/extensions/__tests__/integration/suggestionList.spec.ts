import {
  CompletionContext,
  acceptCompletion,
  autocompletion,
  currentCompletions,
  startCompletion,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { waitFor } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { buildFieldContext, type FieldInput } from '../../fieldContext';
import { codeHinterCompletionSource, suggestionChrome, suggestionOptions } from '../../suggestions';

const address = { line1: 'a', line2: 'b', city: 'Pune', state: 'MH', pin: 1, country: 'IN', lat: 1, lng: 2, note: 'x' };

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
  store.setExposedValues('table', 'components', { selectedRow: { address, total: 240 }, data: [1, 2] });
});

async function rows(text: string, input: FieldInput) {
  const state = EditorState.create({ doc: text });
  const pos = input.mode === 'binding' ? text.indexOf('}}') : text.length;
  const source = codeHinterCompletionSource(() => buildFieldContext(input), document);
  const result = await source(new CompletionContext(state, pos, true));
  return (result?.options ?? []) as unknown as {
    label: string;
    detailText: string;
    valueKind: string;
    steppable: boolean;
    info?: () => HTMLElement;
  }[];
}
const labels = async (text: string, input: FieldInput) => (await rows(text, input)).map(({ label }) => label);

// Break this catches: an empty namespace drops out of the list, or its count is blank.
test('lists an empty namespace with a count of 0 and an entity with its kind', async () => {
  const start = await rows('{{}}', { mode: 'binding' });
  expect(start.find(({ label }) => label === 'variables')?.detailText).toBe('0');
  expect(start.find(({ label }) => label === 'components')?.detailText).toBe('3');
  const components = await rows('{{components.}}', { mode: 'binding' });
  expect(components.find(({ label }) => label === 'table1')?.detailText).toBe('Table');
  const queries = await rows('{{queries.}}', { mode: 'binding' });
  expect(queries.find(({ label }) => label === 'getOrders')?.detailText).toBe('REST API');
});

// Break this catches: the row name a ListView child needs most sits under six namespaces, or secrets leak into a
// component field.
test('puts row names and parameters first and keeps secrets to query fields', async () => {
  expect((await labels('{{}}', { mode: 'binding', rowValues: { listItem: { name: 'A' } } }))[0]).toBe('listItem');
  const queryField = await labels('{{}}', { mode: 'binding', queryId: 'orders', parameters: { city: 'Pune' } });
  expect(queryField[0]).toBe('parameters');
  expect(queryField).toContain('secrets');
  const property = await labels('{{}}', { mode: 'binding', componentId: 'button' });
  expect(property).not.toContain('secrets');
  expect(property).not.toContain('parameters');
});

// Break this catches: a component whose name contains "actions" disappears from a binding, as it did in the old list.
test('offers a component whose name contains "actions"', async () => {
  expect(await labels('{{trans}}', { mode: 'binding' })).toContain('transactions1');
  expect(await labels('{{components.}}', { mode: 'binding' })).toContain('transactions1');
});

// Break this catches: an info pane opens for a plain number, or an object's pane lists every key it has.
test('shows an info pane for an object only, with seven keys and the rest counted', async () => {
  const row = await rows('{{components.table1.selectedRow.}}', { mode: 'binding' });
  expect(row.find(({ label }) => label === 'total')?.info).toBeUndefined();
  const pane = row.find(({ label }) => label === 'address')?.info?.();
  expect(pane?.querySelectorAll('.codehinter-detail-row')).toHaveLength(7);
  expect(pane?.querySelector('.codehinter-card-head')).toHaveTextContent('addressObject');
  expect(pane?.querySelectorAll('.codehinter-mark-small')).toHaveLength(7);
  expect(pane).toHaveTextContent('and 2 more');
});

// Break this catches: the info pane opens past the edge of the window, where nobody can read it.
test('places the info pane beside the list, on the side that has room', () => {
  const view = new EditorView({ doc: '' });
  try {
    const box = (top: number, bottom: number, left = 0, right = 0) => ({ top, bottom, left, right });
    const place = (list = box(300, 500, 100, 380), space = box(0, 900, 0, 1440)) =>
      suggestionOptions(() => buildFieldContext({ mode: 'binding' })).positionInfo(
        view,
        list,
        box(300, 330),
        box(0, 120, 0, 236),
        space
      );
    // Break this catches: the pane stays where the editor parks it, off-screen, because no offset came back.
    expect(place().style).toBe('top: 0px');
    expect(place(undefined, box(0, 380, 0, 1440)).style).toBe('top: -40px');
    expect(place().class).toBe('cm-completionInfo-right');
    expect(place(box(300, 500, 1160, 1440)).class).toBe('cm-completionInfo-left');
  } finally {
    view.destroy();
  }
});

describe('rendered list', () => {
  let controls: ReturnType<typeof createAppBuilderControls>;
  let view: EditorView;

  function open(text: string, input: FieldInput) {
    const field = () => buildFieldContext(input);
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: text,
        selection: { anchor: input.mode === 'binding' ? text.indexOf('}}') : text.length },
        extensions: [
          autocompletion({
            override: [codeHinterCompletionSource(field)],
            ...suggestionOptions(field),
            interactionDelay: 0, // the editor ignores Enter for 75 ms after the list opens
          }),
          suggestionChrome(field),
        ],
      }),
    });
    view.focus();
    startCompletion(view);
    return view;
  }
  const shown = () => currentCompletions(view.state).map(({ label }) => label);
  const option = (label: string) =>
    Array.from(document.querySelectorAll('.cm-tooltip-autocomplete li')).find((item) =>
      item.querySelector('.cm-completionLabel')?.textContent?.startsWith(label)
    );

  beforeEach(() => {
    controls = createAppBuilderControls();
    controls.geometry.textRange();
  });
  afterEach(() => {
    view.destroy();
    view.dom.remove();
    controls.restore();
  });

  // Break this catches: a row loses its right end or chevron, or the header and footer stop following the selection.
  test('shows the count, the chevron, the header and the footer for the selected row', async () => {
    open('{{}}', { mode: 'binding' });
    await waitFor(() => expect(shown()).toContain('components'));
    await waitFor(() =>
      expect(document.querySelector('.codehinter-suggestion-header')).toHaveTextContent('Where to start')
    );
    expect(document.querySelector('.codehinter-suggestion-footer')).toHaveTextContent('Components on this page');
    const components = option('components');
    expect(components?.querySelector('.codehinter-suggestion-detail')).toHaveTextContent('3');
    expect(components?.querySelector('.codehinter-suggestion-chevron')).toBeInTheDocument();
    expect(components?.querySelector('.codehinter-mark')).toHaveClass('codehinter-mark-ns-components');
  });

  // Break this catches: picking a namespace closes the list, so every step needs Ctrl+Space again.
  test('writes the trailing dot and reopens the list after a namespace is picked', async () => {
    open('{{}}', { mode: 'binding' });
    await waitFor(() => expect(shown()[0]).toBe('components'));
    acceptCompletion(view);
    expect(view.state.doc.toString()).toBe('{{components.}}');
    await waitFor(() => expect(shown()).toContain('table1'));
    await waitFor(() =>
      expect(document.querySelector('.codehinter-suggestion-header')).toHaveTextContent('components')
    );
    // An entity with no description leaves the footer to the keyboard hints.
    expect(document.querySelector('.codehinter-suggestion-footer')).toHaveTextContent('↑↓move↵pickescclose');
  });

  // Break this catches: actions mix in with values, or a deprecated action looks current and sorts with the rest.
  test('lists values A to Z, then actions, with deprecated actions struck through and last', async () => {
    open('components.button1.', { mode: 'code', lang: 'javascript' });
    await waitFor(() => expect(shown()).toContain('setText'));
    const all = currentCompletions(view.state);
    const kinds = all.map(({ type }) => type);
    const firstAction = kinds.indexOf('function');
    expect(kinds.slice(firstAction).every((type) => type === 'function')).toBe(true);
    const values = shown().slice(0, firstAction);
    expect(values).toEqual([...values].sort((left, right) => left.localeCompare(right)));
    expect(shown().indexOf('disable')).toBeGreaterThan(shown().indexOf('setVisibility'));
    expect(option('disable')).toHaveClass('codehinter-deprecated');
    expect(option('setText')).not.toHaveClass('codehinter-deprecated');
    expect(option('setText')?.querySelector('.codehinter-mark')).toHaveClass('codehinter-mark-action');
    expect(option('buttonText')?.querySelector('.codehinter-mark')).toHaveClass('codehinter-mark-text');
    expect(option('setText')?.querySelector('.codehinter-suggestion-chevron')).not.toBeInTheDocument();
  });
});
