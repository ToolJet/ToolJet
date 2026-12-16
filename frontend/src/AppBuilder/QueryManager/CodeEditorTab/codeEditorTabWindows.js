// Browser tabs the app opened to edit a query's code, by query id. Window objects stay out of the store:
// it holds only the ids (queryPanel.codeEditorTabQueryIds).
//
// Styling the tab and the context code in it reads are shared with pop-out panels (AppBuilder/PopOut:
// `mirrorStyles`, `PanelWindowContext`). Opening and tracking stay here: a code-editor tab is a browser tab,
// not a sized window, and there is one per query, reused when it is opened again, while `openPanelWindow`
// opens a sized window for one panel's element.
const tabs = new Map();

export const codeEditorTabWindowName = (queryId) => `tj-query-code-${queryId}`;

// Must run inside the click handler, or the browser blocks the new tab.
export const openCodeEditorTabWindow = (queryId) => {
  const existing = tabs.get(queryId);
  if (existing && !existing.closed) {
    existing.focus();
    return existing;
  }
  const tab = window.open('', codeEditorTabWindowName(queryId));
  if (tab) tabs.set(queryId, tab);
  return tab;
};

export const getCodeEditorTabWindow = (queryId) => tabs.get(queryId);

export const forgetCodeEditorTabWindow = (queryId) => tabs.delete(queryId);

export const closeAllCodeEditorTabWindows = () => {
  tabs.forEach((tab) => tab.close());
  tabs.clear();
};
