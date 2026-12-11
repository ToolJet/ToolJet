import { fitsContentInView } from '@/AppBuilder/_helpers/dynamicHeightPolicy';
import { heightContractOf } from './contracts';
import { roundUpToGridRow } from './gridRowFill';
import { listviewRowCount } from './containerHeight';
import { resolveWidgetVisibility } from './visibility';

// ─────────────────────────────────────────────────────────────────────────────
// Module scope: everything the engine reads about the widgets of one module on
// its current page, for one layout (desktop or mobile). The store getters are
// bound to the module here, so the engine never passes a moduleId around.
//
// The engine makes one per module per pass and drops it afterwards, so its
// caches never go stale.
// ─────────────────────────────────────────────────────────────────────────────

// Widgets on the main canvas (or a module's root canvas) have no parent.
const ROOT = null;

// Each canvas id → the ids of the widgets on it, so a canvas's widgets are a lookup, not a scan of the page.
const groupWidgetsByCanvas = (components) => {
  const widgetsByCanvas = new Map();
  for (const [id, component] of Object.entries(components)) {
    const canvasId = component?.component?.parent ?? ROOT;
    if (!widgetsByCanvas.has(canvasId)) widgetsByCanvas.set(canvasId, []);
    widgetsByCanvas.get(canvasId).push(id);
  }
  return widgetsByCanvas;
};

/**
 * @param {object} state  the App Builder store state
 * @param {string} moduleId  'canvas' for the app, else a module instance's id
 * @param {string} currentLayout  'desktop' or 'mobile'
 */
export const createModuleScope = (state, moduleId, currentLayout) => {
  const components = state.getCurrentPageComponents(moduleId) || {};
  const widgetsByCanvas = groupWidgetsByCanvas(components);
  const typeOf = (id) => components[id]?.component?.component;

  const getResolvedComponent = (id, contextIndices) => {
    const resolved = state.getResolvedComponent(id, contextIndices, moduleId);

    // Return as it is for components other than ModuleContainer
    if (moduleId === 'canvas' || !resolved?.properties || typeOf(id) !== 'ModuleContainer') return resolved;

    // An embedded module's root ModuleContainer takes its Dynamic height from the Module widget using it (on the main canvas, with the module's id).
    // Its own setting is only the module editor's default.
    const moduleWidgetDynamicHeight = state.getResolvedComponent(moduleId, null, 'canvas')?.properties?.dynamicHeight;
    if (moduleWidgetDynamicHeight === undefined || resolved.properties.dynamicHeight === moduleWidgetDynamicHeight) {
      return resolved;
    }
    return { ...resolved, properties: { ...resolved.properties, dynamicHeight: moduleWidgetDynamicHeight } };
  };

  const getExposed = (id, contextIndices, property) =>
    state.getExposedPropertyForAdditionalActions(id, contextIndices, property, moduleId);

  // Whether the module is shown in the editor, which draws a hidden widget (knownHeight).
  const isEdited = state.modeStore?.modules?.[moduleId]?.currentMode === 'edit';

  const savedHeights = new Map(); // widget id → savedHeight
  const ancestors = new Map(); // widget id → ancestorsOf

  const savedLayout = (id) => components[id]?.layouts?.[currentLayout];
  const contractOf = (id) => heightContractOf(typeOf(id));

  // The height the editor draws the widget at: its saved height, plus the label row a top-aligned input adds.
  const savedHeight = (id) => {
    if (!savedHeights.has(id)) {
      const styles = components[id]?.component?.definition?.styles;
      const drawn = state.calculateMoveableBoxHeightWithId(id, currentLayout, styles, moduleId);
      savedHeights.set(id, typeof drawn === 'number' ? drawn : (savedLayout(id)?.height ?? 0));
    }
    return savedHeights.get(id);
  };

  const childrenOf = (canvasId) => widgetsByCanvas.get(canvasId ?? ROOT) ?? [];

  // Every canvas that holds a widget, in page order; the root canvas is null.
  const canvases = () => [...widgetsByCanvas.keys()];

  // The widget a canvas belongs to: a Container's canvas is its own id, a
  // tab's is `<tabs id>-<tab id>`, a modal header's `<modal id>-header`.
  // Null for the root canvas, or a canvas whose widget is not on this page.
  const ownerOf = (canvasId) => {
    if (canvasId == null) return null;
    const ownerId = state.getBaseParentId(canvasId);
    return components[ownerId] ? ownerId : null;
  };

  // The containers around a widget, innermost first, each with the canvas of it the widget's branch sits on.
  // Stops if a corrupt parent chain loops back on itself.
  const ancestorsOf = (id) => {
    if (ancestors.has(id)) return ancestors.get(id);
    const found = [];
    const seen = new Set([id]);
    let canvasId = components[id]?.component?.parent;
    let owner = ownerOf(canvasId);
    while (owner && !seen.has(owner)) {
      found.push({ owner, canvasId });
      seen.add(owner);
      canvasId = components[owner]?.component?.parent;
      owner = ownerOf(canvasId);
    }
    ancestors.set(id, found);
    return found;
  };

  // Whether a canvas is drawn once per row: a List view's own canvas, which has the list's id. A pack's drop area (`<id>-<slot>`) is drawn once.
  const isRowCanvas = (canvasId) => canvasId != null && contractOf(canvasId)?.content === 'rows';

  // How many containers a widget sits in: 0 on the root canvas.
  const depthOf = (id) => ancestorsOf(id).length;

  // The lists a widget is drawn in, innermost first. Only a list's own canvas is drawn once per row: a pack's drop
  // area (`<id>-<slot>`) is drawn once, so a widget in it gets no row index from that pack.
  const listsAround = (id) =>
    ancestorsOf(id)
      .filter(({ canvasId }) => isRowCanvas(canvasId))
      .map(({ owner }) => owner);

  // How many lists a widget sits in: each adds one row index to its context.
  const rowDepthOf = (id) => listsAround(id).length;

  // The nearest list a widget is drawn in, whose rows its last row index counts; null outside any row.
  const listAround = (id) => listsAround(id)[0] ?? null;

  // How many rows a list draws in a given context. A native List view's come from its data. A list whose own code
  // draws its rows (`measured`) sets up one exposed slot per row for its components when it draws them
  // (initExposedValueArrayForChildren), nested by the outer rows' indices, so they are counted there. Not drawn yet
  // is no rows.
  const rowCountOf = (list, contextIndices) => {
    if (!contractOf(list)?.measured) return listviewRowCount(getResolvedComponent(list, contextIndices)?.properties);
    const first = childrenOf(list)[0];
    let rows = state.resolvedStore?.modules?.[moduleId]?.exposedValues?.components?.[first];
    for (const index of contextIndices ?? []) rows = Array.isArray(rows) ? rows[index] : undefined;
    return Array.isArray(rows) ? rows.length : 0;
  };

  const isVisible = (id, contextIndices) =>
    resolveWidgetVisibility({
      componentId: id,
      contextIndices,
      currentLayout,
      getResolvedComponent,
      getExposedPropertyForAdditionalActions: getExposed,
    });

  // Collapse when hidden is not built in the editor yet: there a hidden widget keeps its room (knownHeight).
  const isCollapsible = (id, contextIndices) =>
    !isEdited && getResolvedComponent(id, contextIndices)?.properties?.collapseWhenHidden === true;

  const isJsonSchemaForm = (id) => {
    const generateFormFrom = components[id]?.component?.definition?.properties?.generateFormFrom?.value;
    return state.getResolvedValue(generateFormFrom, undefined, moduleId) === 'jsonSchema';
  };

  const currentTabOf = (id, contextIndices) => getExposed(id, contextIndices, 'currentTab');

  // The height a widget is known to have when this pass did not decide it: its last rendered height when it sizes
  // to its content (by the same rule the canvas draws it with, fitsContentInView, or an Accordion opening and
  // closing), else its drawn height. A rendered height of 0 means not drawn yet.
  // A hidden widget in the editor is drawn as a thin strip and keeps the room it was drawn with (D7).
  const knownHeight = (id, contextIndices, renderedLayout) => {
    const properties = getResolvedComponent(id, contextIndices)?.properties;
    const sizesToContent = fitsContentInView(typeOf(id), properties) || contractOf(id)?.followsExpansion === true;
    const renderedHeight = renderedLayout?.height ?? 0; // 0 until it has been drawn
    if (!sizesToContent || renderedHeight <= 0) return savedHeight(id);
    if (isEdited && !isVisible(id, contextIndices)) return savedHeight(id);
    // Content decides it, so it takes whole grid rows (D9): its box is filled to match (gridRowFill.js).
    return roundUpToGridRow(renderedHeight);
  };

  return {
    moduleId,
    currentLayout,
    components,
    getResolvedComponent,
    getExposed,
    savedLayout,
    savedHeight,
    typeOf,
    contractOf,
    childrenOf,
    canvases,
    ownerOf,
    isRowCanvas,
    depthOf,
    rowDepthOf,
    listAround,
    rowCountOf,
    isVisible,
    isCollapsible,
    isJsonSchemaForm,
    currentTabOf,
    knownHeight,
  };
};
