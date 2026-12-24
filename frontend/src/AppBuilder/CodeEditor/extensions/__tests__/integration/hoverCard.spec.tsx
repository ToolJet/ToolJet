import { autocompletion, completionStatus, startCompletion } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { act, fireEvent, waitFor } from '@/test/test-utils';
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
// Focus only moves inside an element that is in the document.
const owner = (dom?: HTMLElement) => dom && document.body.appendChild(dom);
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

describe('value tree', () => {
  const order = { id: 7, customer: { name: 'Asha', address: { city: 'Pune', pin: '411001' } }, tags: ['a', 'b'] };
  const row = (dom: HTMLElement | undefined, name: string) =>
    Array.from(dom?.querySelectorAll<HTMLElement>('[role=treeitem]') ?? []).find(
      (item) => item.children[1]?.textContent === name
    ) as HTMLElement;
  const names = (dom?: HTMLElement) =>
    Array.from(dom?.querySelectorAll('[role=treeitem]') ?? []).map((item) => item.children[1]?.textContent);
  const open = () => card('{{components.table1.selectedRow}}', 'selectedRow', { mode: 'binding' });

  beforeEach(() => useStore.getState().setExposedValues('table', 'components', { selectedRow: order }));

  // Break this catches: a nested object can only be read by leaving the card, or a card remembers what was open.
  test('opens a nested object in place on click, as deep as it goes, and starts closed every time', async () => {
    const dom = await open();
    expect(names(dom)).toEqual(['id', 'customer', 'tags']);
    expect(row(dom, 'id')).not.toHaveAttribute('aria-expanded');
    expect(row(dom, 'customer')).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(row(dom, 'customer'));
    fireEvent.click(row(dom, 'address'));
    expect(names(dom)).toEqual(['id', 'customer', 'name', 'address', 'city', 'pin', 'tags']);
    expect(row(dom, 'city')).toHaveTextContent('Pune');
    expect(row(dom, 'city')).toHaveAttribute('aria-level', '3');
    // Break this catches: deep rows squeeze their values out of a card that never widens.
    expect(dom?.style.getPropertyValue('--codehinter-tree-depth')).toBe('2');

    // Closing a row closes what was open under it.
    fireEvent.click(row(dom, 'customer'));
    expect(names(dom)).toEqual(['id', 'customer', 'tags']);
    expect(dom?.style.getPropertyValue('--codehinter-tree-depth')).toBe('0');
    fireEvent.click(row(dom, 'customer'));
    expect(names(dom)).toEqual(['id', 'customer', 'name', 'address', 'tags']);

    expect(names(await open())).toEqual(['id', 'customer', 'tags']);
  });

  // Break this catches: the tree works with a mouse only.
  test('moves with the arrow keys and opens and closes a row from the keyboard', async () => {
    const dom = await open();
    owner(dom);
    row(dom, 'id').focus();
    fireEvent.keyDown(row(dom, 'id'), { key: 'ArrowDown' });
    expect(dom?.ownerDocument.activeElement).toBe(row(dom, 'customer'));
    fireEvent.keyDown(row(dom, 'customer'), { key: 'ArrowRight' });
    expect(names(dom)).toContain('address');
    fireEvent.keyDown(row(dom, 'customer'), { key: 'ArrowLeft' });
    expect(names(dom)).not.toContain('address');
    fireEvent.keyDown(row(dom, 'customer'), { key: 'Enter' });
    expect(names(dom)).toContain('address');
  });

  // Break this catches: a long list floods the card, or the rows past the first few cannot be reached from it.
  test('caps a long level and shows the rest when asked', async () => {
    act(() =>
      useStore.getState().setExposedValues('table', 'components', {
        selectedRow: Object.fromEntries(Array.from({ length: 9 }, (_, index) => ['field' + index, index])),
      })
    );
    const dom = await open();
    expect(names(dom)).toHaveLength(6);
    fireEvent.click(dom?.querySelector('button.codehinter-card-more') as HTMLElement);
    expect(names(dom)).toHaveLength(9);
    expect(dom?.querySelector('.codehinter-card-more')).toBeNull();
  });

  // Break this catches: what a query returned sits below its status fields, where nobody looks first.
  test("leads a query's card with data", async () => {
    const dom = await card('{{queries.getOrders.data}}', 'getOrders', { mode: 'binding' });
    expect(names(dom)[0]).toBe('data');
  });

  // Break this catches: opening a secret namespace inside the tree shows what its own card masks.
  test('masks secrets inside the tree', async () => {
    act(() =>
      useStore.setState((state: any) => {
        state.license = {
          ...state.license,
          featureAccess: { ...state.license?.featureAccess, serverSideGlobalResolve: true },
        };
      })
    );
    act(() => useStore.getState().setResolvedGlobals('theme', { name: 'light' }));
    const dom = await card('{{globals.server}}', 'globals', { mode: 'binding', queryId: 'orders' });
    const more = dom?.querySelector('button.codehinter-card-more');
    if (more) fireEvent.click(more);
    fireEvent.click(row(dom, 'server'));
    const inside = Array.from(dom?.querySelectorAll('[aria-level="2"]') ?? []);
    expect(inside.length).toBeGreaterThan(0);
    inside.forEach((item) => expect(item.children[2]).toHaveTextContent('••••'));
  });
});
