import React from 'react';
import { EditorView, tooltips } from '@codemirror/view';

// The document a code editor renders into. The app's own document unless the editor is portalled into
// another browser tab (QueryManager/CodeEditorTab), whose autocomplete must open in that tab.
export const CodeEditorDocumentContext = React.createContext(/** @type {Document | null} */ (null));

// One tooltip extension per document: anything fed into CodeMirror's `extensions` must keep a stable
// identity (see MultiLineCodeEditor), and tooltips go to <body> to escape the editor's overflow.
// They sit in a host of their own that carries `dark-theme` while the editor's theme is dark; <body> does
// not carry it in the App Builder, so the popups would otherwise keep the light tokens.
const tooltipExtensions = new WeakMap();

export const getTooltipExtension = (ownerDocument) => {
  if (!tooltipExtensions.has(ownerDocument)) {
    const host = ownerDocument.body.appendChild(ownerDocument.createElement('div'));
    host.className = 'codehinter-popups';
    tooltipExtensions.set(ownerDocument, [
      tooltips({ parent: host }),
      EditorView.updateListener.of(({ state }) =>
        host.classList.toggle('dark-theme', state.facet(EditorView.darkTheme))
      ),
    ]);
  }
  return tooltipExtensions.get(ownerDocument);
};
