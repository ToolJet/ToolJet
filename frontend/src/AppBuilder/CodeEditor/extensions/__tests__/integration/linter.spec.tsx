import { diagnosticCount, forceLinting, forEachDiagnostic } from '@codemirror/lint';
import { history, undo } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { act, renderHook, waitFor } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { useCodeHinterExtensions } from '../..';
import { buildFieldContext } from '../../fieldContext';
import { hoverAt } from '../../hoverCard';
import { warningPreferences, WARNING_PREFERENCES_KEY } from '../../warningPreferences';

const editors: EditorView[] = [];
afterEach(() =>
  editors.splice(0).forEach((editor) => {
    editor.destroy();
    editor.dom.remove();
  })
);

function setup(
  probe: (diagnostics: { message: string }[]) => void = () => {},
  text = 'Label: {{components.buton1.buttonText}}'
) {
  seedApp({ button: componentDefinition('button', 'button1', 'Button') });
  const { result } = renderHook(() =>
    useCodeHinterExtensions({
      mode: 'binding',
      lang: 'javascript',
      onDiagnostics: probe,
      componentId: 'button',
      fieldKey: 'text',
    })
  );
  const state = EditorState.create({ doc: text, extensions: [history(), result.current] });
  const view = new EditorView({ state, parent: document.body });
  editors.push(view);
  return view;
}

test('checks a field after focus, holds back at the cursor, and refreshes after a rename', async () => {
  const view = setup();
  const start = view.state.doc.toString().indexOf('buton1');
  await act(async () => forceLinting(view));
  expect(diagnosticCount(view.state)).toBe(0);

  const focus = jest.spyOn(view, 'hasFocus', 'get').mockReturnValue(true);
  view.dispatch({ selection: { anchor: start + 6 } });
  await act(async () => forceLinting(view));
  expect(diagnosticCount(view.state)).toBe(0);

  focus.mockReturnValue(false);
  view.dispatch({ selection: view.state.selection });
  await act(async () => forceLinting(view));
  expect(diagnosticCount(view.state)).toBe(1);
  forEachDiagnostic(view.state, (item, from, to) => {
    expect(item.message).toBe('No component is named buton1');
    expect(view.state.sliceDoc(from, to)).toBe('buton1');
  });

  act(() => useStore.getState().renameComponentNameIdMapping('button1', 'buton1', 'canvas'));
  await waitFor(() => expect(diagnosticCount(view.state)).toBe(0), { timeout: 1500 });
});

test('applies a shifted quick fix in one undo step and returns focus to the field', async () => {
  const view = setup();
  const focus = jest.spyOn(view, 'hasFocus', 'get').mockReturnValue(true);
  await act(async () => forceLinting(view));
  view.dispatch({ changes: { from: 0, insert: 'Hi ' } });
  const restoreFocus = jest.spyOn(view, 'focus').mockImplementation(() => {});
  forEachDiagnostic(view.state, (item, from, to) => {
    item.actions?.[0].apply(view, from, to);
  });
  expect(view.state.doc.toString()).toBe('Hi Label: {{components.button1.buttonText}}');
  expect(restoreFocus).toHaveBeenCalled();
  expect(undo(view)).toBe(true);
  expect(view.state.doc.toString()).toBe('Hi Label: {{components.buton1.buttonText}}');
  focus.mockRestore();
});

// Break this catches: warning preferences remove Errors, or two Warnings are underlined.
test('shows every Error and one Warning and refreshes after Ignore, Reset, and switch changes', async () => {
  const text = '{{ components.button1.buttonTex }} {{ globals.currentUsr }} {{ queries.missing.data }}';
  const onDiagnostics = jest.fn();
  const view = setup(onDiagnostics, text);
  const appId = 'codehinter-integration';
  act(() => useStore.getState().setApp({ appId, buildMode: 'visual' }, 'canvas'));
  const focus = jest.spyOn(view, 'hasFocus', 'get').mockReturnValue(true);
  const visible = () => {
    const levels: string[] = [];
    forEachDiagnostic(view.state, (item) => {
      levels.push(item.severity);
    });
    return levels;
  };

  try {
    await act(async () => forceLinting(view));
    expect(visible()).toEqual(['warning', 'error']);
    expect(onDiagnostics.mock.lastCall?.[0].map(({ ruleId }) => ruleId)).toEqual([
      'unknown-query',
      'unknown-property',
      'unknown-key',
    ]);

    let ignore: (() => void) | undefined;
    forEachDiagnostic(view.state, (item, from, to) => {
      if (item.severity === 'warning') {
        const action = item.actions?.find((entry) => entry.name === 'Ignore');
        if (action) ignore = () => action.apply(view, from, to);
      }
    });
    expect(ignore).toBeDefined();
    await act(async () => ignore?.());
    await waitFor(() =>
      expect(onDiagnostics.mock.lastCall?.[0].map(({ ruleId }) => ruleId)).toEqual(['unknown-query', 'unknown-key'])
    );

    await act(async () => {
      warningPreferences.setWarningsOn(false);
    });
    await waitFor(() => expect(visible()).toEqual(['error']));

    await act(async () => {
      expect(warningPreferences.reset(appId)).toBe(1);
      warningPreferences.setWarningsOn(true);
    });
    await waitFor(() => expect(visible()).toEqual(['warning', 'error']));
  } finally {
    focus.mockRestore();
    localStorage.removeItem(WARNING_PREFERENCES_KEY);
    await act(async () => warningPreferences.sync(null));
  }
});

// Break this catches: a Warning that got no underline hovers as a plain value card, with no message or fix.
test('gives a Warning without an underline one hover card with its message, fix and Ignore', async () => {
  const text = '{{ components.button1.buttonTex }} {{ page.nme }}';
  const view = setup(() => {}, text);
  const appId = 'codehinter-hover';
  act(() => useStore.getState().setApp({ appId, buildMode: 'visual' }, 'canvas'));
  const focus = jest.spyOn(view, 'hasFocus', 'get').mockReturnValue(true);
  const context = buildFieldContext({ mode: 'binding', componentId: 'button', fieldKey: 'text' });
  try {
    await act(async () => forceLinting(view));
    expect(diagnosticCount(view.state)).toBe(1);
    // The underlined Warning is left to the editor's own tooltip.
    expect(hoverAt(view, text.indexOf('buttonTex'), context)).toBeNull();
    const tooltip = hoverAt(view, text.indexOf('nme'), context);
    let card: HTMLElement | undefined;
    await act(async () => {
      card = tooltip?.create(view).dom;
    });
    expect(card).toHaveTextContent('Did you mean name?');
    expect(card).not.toHaveTextContent('empty');
    const [fix, ignore] = Array.from(card?.querySelectorAll('button') ?? []);
    expect(fix).toHaveTextContent('Change to name');
    expect(ignore).toHaveTextContent('Ignore');
    await act(async () => fix.click());
    expect(view.state.doc.toString()).toBe('{{ components.button1.buttonTex }} {{ page.name }}');
  } finally {
    focus.mockRestore();
    localStorage.removeItem(WARNING_PREFERENCES_KEY);
    await act(async () => warningPreferences.sync(null));
  }
});
