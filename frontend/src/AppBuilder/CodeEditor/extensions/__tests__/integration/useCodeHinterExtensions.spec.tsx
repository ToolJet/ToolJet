import React from 'react';
import {
  CompletionContext,
  currentCompletions,
  startCompletion,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { diagnosticCount, forceLinting } from '@codemirror/lint';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { act, renderHook, waitFor } from '@/test/test-utils';
import { seedApp } from '@/test/app-builder/seed';
import useStore from '@/AppBuilder/_stores/store';
import useWorkflowStore from '@/_stores/workflowStore';
import { SAMPLE_WORKFLOW_HINTS } from '../../../__tests__/fixtures/sampleHints';
import { CodeEditorDocumentContext, getTooltipExtension } from '../../../codeEditorDocument';
import { useCodeHinterExtensions } from '../..';

const views: EditorView[] = [];

function createEditor(doc: string, cursor: number, extensions: Extension[]) {
  const view = new EditorView({
    state: EditorState.create({ doc, selection: { anchor: cursor }, extensions }),
  });
  views.push(view);
  return view;
}

afterEach(() => {
  views.splice(0).forEach((view) => view.destroy());
});

beforeEach(() => {
  seedApp({});
  const state = useStore.getState();
  state.dataQuery.setQueries([
    { id: 'query-orders', name: 'getOrders', kind: 'runjs', options: { code: 'return [];' }, data_source_id: null },
  ]);
  state.setQueryMapping();
  state.initSuggestions();
});

test('keeps the extension array across rerenders with the same inputs', () => {
  const { result, rerender } = renderHook(() => useCodeHinterExtensions({ mode: 'binding', lang: 'javascript' }));
  const extensions = result.current;

  rerender();

  expect(result.current).toBe(extensions);
});

test('keeps the existing Python language completion source', async () => {
  const { result } = renderHook(() => useCodeHinterExtensions({ mode: 'code', layout: 'multiline', lang: 'python' }));
  const input = 'queries.getOr';
  const state = EditorState.create({ doc: input, extensions: result.current });
  const sources = state.languageDataAt<CompletionSource>('autocomplete', input.length);
  const context = new CompletionContext(state, input.length, true);
  const completions = await Promise.all(sources.map((complete) => complete(context)));
  const labels = completions.flatMap((result) => result?.options.map(({ label }) => label) ?? []);
  expect(labels).toContain('queries.getOrders');
});

test('keeps legacy workflow suggestions outside bindings without attaching linting', async () => {
  act(() => useWorkflowStore.getState().actions.setSuggestions(SAMPLE_WORKFLOW_HINTS));
  const { result, unmount } = renderHook(() => useCodeHinterExtensions({ mode: 'binding', lang: 'javascript' }));
  const extensions = result.current;
  const input = 'queries.fetch';
  const view = createEditor(input, input.length, extensions);

  try {
    expect(startCompletion(view)).toBe(true);
    await waitFor(() =>
      expect(currentCompletions(view.state).map(({ label }) => label)).toEqual([
        'queries.fetchTickets',
        'queries.fetchTickets.data',
      ])
    );
    const state = view.state;
    await act(async () => forceLinting(view));
    expect(view.state).toBe(state);
    expect(diagnosticCount(view.state)).toBe(0);
  } finally {
    unmount();
  }
});

test.each(['binding', 'code'] as const)('uses the tooltip extension for the editor document in %s mode', (mode) => {
  const ownerDocument = document.implementation.createHTMLDocument('Code editor');
  const { result } = renderHook(() => useCodeHinterExtensions({ mode, lang: 'javascript' }), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <CodeEditorDocumentContext.Provider value={ownerDocument}>{children}</CodeEditorDocumentContext.Provider>
    ),
  });

  expect(result.current).toContain(getTooltipExtension(ownerDocument));
});
