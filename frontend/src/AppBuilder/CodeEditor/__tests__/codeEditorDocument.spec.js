/**
 * A code editor's autocomplete opens in the document the editor renders into, so an editor portalled
 * into another browser tab shows it there instead of in the app tab.
 */
import { EditorView } from '@codemirror/view';
import { getTooltipExtension } from '@/AppBuilder/CodeEditor/codeEditorDocument';

test('keeps one stable extension per document', () => {
  const otherDocument = document.implementation.createHTMLDocument('');

  expect(getTooltipExtension(document)).toBe(getTooltipExtension(document));
  expect(getTooltipExtension(otherDocument)).not.toBe(getTooltipExtension(document));
});

// Break this catches: the editor's popups keep the light tokens in dark mode, a white card on a dark panel.
test('gives the popups the dark tokens while the editor theme is dark', () => {
  const view = new EditorView({
    parent: document.body,
    extensions: [getTooltipExtension(document), EditorView.theme({}, { dark: true })],
  });
  view.dispatch({ changes: { from: 0, insert: 'a' } });
  expect(document.querySelector('.codehinter-popups')).toHaveClass('dark-theme');
  view.destroy();
});
