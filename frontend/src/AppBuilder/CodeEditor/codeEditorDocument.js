import { tooltips } from '@codemirror/view';

// A code editor renders into the document of the window it is shown in (`usePanelWindow()` from
// `AppBuilder/PopOut/PanelWindowContext`): the app's own, a pop-out panel's, or a code-editor tab's
// (QueryManager/CodeEditorTab). Its autocomplete must open in that document.

// One tooltip extension per document: anything fed into CodeMirror's `extensions` must keep a stable
// identity (see MultiLineCodeEditor), and tooltips go to <body> to escape the editor's overflow.
const tooltipExtensions = new WeakMap();

export const getTooltipExtension = (ownerDocument) => {
  if (!tooltipExtensions.has(ownerDocument)) {
    tooltipExtensions.set(ownerDocument, tooltips({ parent: ownerDocument.body }));
  }
  return tooltipExtensions.get(ownerDocument);
};
