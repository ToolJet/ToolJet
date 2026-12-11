import { ui2RowFloor } from '@/AppBuilder/_helpers/dynamicHeightPolicy';
import {
  getContentSlotId,
  listviewFallbackRowHeight,
  listviewRowCount,
  listviewRowHeight,
  resolveContainerHeight,
  ui2RowHeight,
} from './containerHeight';
import { resolveFlexContainerHeight } from './flexContainerHeight';
import { getDynamicLayoutKey, normalizeLayoutContext } from './layoutKeys';
import { createArrangementCache } from './arrangement';
import { createModuleScope } from './moduleScope';
import { contentBottom, solveTops } from './solver';
import { createWorkQueue } from './workQueue';
import { toGridRows } from './gridRowFill';

// ─────────────────────────────────────────────────────────────────────────────
// Dynamic height engine: turns a batch of height changes into one
// `temporaryLayouts` write.
//
// A pass starts from the widgets that changed and works outwards:
//
//   widget  → its height: measured for a leaf, sized from its content for a
//             container (containerHeight.js)
//   canvas  → the solver places the widgets on it; each one whose top or
//             height moved is written
//   owner   → the container the canvas belongs to is sized again, and so on
//             up to the root canvas
//
// Deeper work runs first (workQueue.js), so a container is sized after
// everything inside it. Work stops at a widget whose height did not change:
// nothing outside it can have moved.
//
// Only each widget's rendered top and height are written; saved layouts are
// never touched. Nothing here reads the DOM (a FlexContainer's width comes from
// the caller, `measureWidth`) or names a widget type (contracts.js does).
//
// List view rows: a List view's canvas is drawn once per row, and a widget in
// a row has the row's index at the end of its context (`[row]`, or
// `[outer row, row]` in a nested list). Each row is solved like any canvas and
// its height written under the list's key at that row; then the list is sized
// from its rows. A list that draws its own rows (`measured` in its contract)
// has its rows solved the same way but measures its own height.
//
// A widget that fails throws outside production, so tests and local runs catch
// it. In production the rest of the pass is still written, the failure is
// logged, and `onError` lets the caller recover.
// ─────────────────────────────────────────────────────────────────────────────

// The canvas key of the main canvas (and a module's root canvas): no widget id
// looks like this.
export const ROOT_CANVAS = '<root>';

// Work levels. A widget inside d containers runs at 2d + 1. The canvas holding
// it runs at 2d, after every widget on it. That canvas's owner sits inside
// d − 1 containers, so it runs at 2d − 1, right after its canvas.
const widgetLevel = (depth) => 2 * depth + 1;
const canvasLevel = (depth) => 2 * depth;

const layoutKeyOf = (scope, id, context) => getDynamicLayoutKey(id, context, scope.moduleId);
const canvasKeyOf = (scope, canvasId, context) => getDynamicLayoutKey(canvasId ?? ROOT_CANVAS, context, scope.moduleId);

// The context a row's list is drawn in: the row's context without its own index.
const outerContextOf = (rowContext) => normalizeLayoutContext(rowContext.slice(0, -1));

const isProduction = () => process.env.NODE_ENV === 'production';

// Each canvas's saved order and blockers, kept between passes until its page is edited (arrangement.js). Only the
// tops are solved again for each pass's heights.
const arrangements = createArrangementCache();

// A canvas's arrangement does not depend on the row it is drawn in, so one is kept per canvas, not per row.
const arrangementKeyOf = (canvasId) => canvasId ?? ROOT_CANVAS;

// One pass over the store state it was created from. Everything it decides is
// kept here until `run` returns, so the store is written once.
const createPass = (state, { measureWidth }) => {
  // ── What the pass keeps ───────────────────────────────────────────────────

  const temporaryLayouts = state.temporaryLayouts || {};
  const queue = createWorkQueue();

  const scopes = new Map(); // moduleId → module scope (moduleScope.js)
  const measured = new Map(); // layout key → height the browser reported
  const heights = new Map(); // layout key → height decided in this pass
  const solvedCanvases = new Map(); // canvas key → { bottom }, in the order they were solved
  const failures = []; // { item, error } of each item that threw
  const contexts = new Map(); // `<moduleId>|<widget id>` → every context it is drawn in (contextsOf)
  const patch = {}; // layout key → { top, height }, or { height } for a flex child or a modal body
  let rootMoved = false;

  // ── Reading the page ──────────────────────────────────────────────────────

  const scopeOf = (moduleId) => {
    if (!scopes.has(moduleId)) scopes.set(moduleId, createModuleScope(state, moduleId, state.currentLayout));
    return scopes.get(moduleId);
  };

  // On the page, drawn in this layout, on a canvas that is drawn (the root, or
  // one whose owner is on the page), and with a row index for each List view
  // around it. Anything else is not on screen.
  const isPlaced = (scope, id, context) => {
    if (!scope.savedLayout(id)) return false;
    if ((context?.length ?? 0) !== scope.rowDepthOf(id)) return false;
    const canvasId = scope.components[id].component?.parent;
    return canvasId == null || scope.ownerOf(canvasId) !== null;
  };

  // A row of a List view asking to be sized: the list's id with the row's context, one index longer than the list's
  // own. Its canvas sits one level inside the list.
  const isRowOf = (scope, id, context) =>
    scope.contractOf(id)?.content === 'rows' && (context?.length ?? 0) > scope.rowDepthOf(id);

  // Every context a widget is drawn in: one per row of each List view around it (nested lists multiply), or just the
  // root context outside any list.
  // Cached per module: one module used twice shares its widget ids, not its rows.
  const contextsOf = (scope, id) => {
    const cacheKey = `${scope.moduleId}|${id}`;
    if (contexts.has(cacheKey)) return contexts.get(cacheKey);
    const list = scope.listAround(id);
    const drawnIn = list
      ? contextsOf(scope, list).flatMap((outer) =>
          Array.from({ length: scope.rowCountOf(list, outer) }, (_, row) => [...(outer ?? []), row])
        )
      : [null];
    contexts.set(cacheKey, drawnIn);
    return drawnIn;
  };

  // The height a widget is drawn at before this pass.
  const drawnHeight = (scope, id, key) => temporaryLayouts[key]?.height ?? scope.savedHeight(id);

  // The height a widget takes in this pass: decided by this pass, else the
  // height it is known to have.
  const currentHeight = (scope, id, context, key) =>
    heights.has(key) ? heights.get(key) : scope.knownHeight(id, context, temporaryLayouts[key]);

  // A leaf's height: the one the browser measured, if it sizes to its content, else the one it is known to have.
  const leafHeight = (scope, id, context, key) =>
    scope.knownHeight(id, context, measured.has(key) ? { height: measured.get(key) } : temporaryLayouts[key]);

  // ── Queueing work ─────────────────────────────────────────────────────────

  const queueWidget = (scope, id, context, asked) => {
    const key = `widget|${layoutKeyOf(scope, id, context)}`;
    queue.add(widgetLevel(scope.depthOf(id)), key, { kind: 'widget', scope, id, context, asked });
  };

  // `depth` is the depth of the widgets on the canvas.
  const queueCanvas = (scope, canvasId, context, depth) => {
    const key = `canvas|${canvasKeyOf(scope, canvasId, context)}`;
    queue.add(canvasLevel(depth), key, { kind: 'canvas', scope, canvasId, context });
  };

  // ── Writing patch ─────────────────────────────────────────────────────────

  // Writes a widget's rendered top and height (`next`) if either moved. Only
  // these two: its column and width always come from its saved layout. A flex
  // child gets no top, since flex rules place it.
  const write = (scope, id, key, next, onRoot) => {
    const drawn = temporaryLayouts[key];
    const drawnTop = drawn?.top ?? scope.savedLayout(id).top ?? 0;
    const topMoved = 'top' in next && next.top !== drawnTop;
    if (!topMoved && next.height === drawnHeight(scope, id, key)) return;
    patch[key] = next;
    if (onRoot) rootMoved = true;
  };

  // A modal's body is drawn over the page, so only its height is written, under
  // its own `-body` key (ModalV2 reads it there).
  const writeBody = (scope, id, context, height) => {
    const bodyKey = `${layoutKeyOf(scope, id, context)}-body`;
    if (temporaryLayouts[bodyKey]?.height !== height) patch[bodyKey] = { height };
  };

  // ── Placing a canvas ──────────────────────────────────────────────────────

  // A FlexContainer's children: flex rules place them, so each only gets its
  // height. The container's own height comes from the flex layout (flexHeightOf).
  const placeFlexChildren = (scope, canvasId, context) => {
    for (const id of scope.childrenOf(canvasId)) {
      if (!scope.savedLayout(id)) continue;
      const key = layoutKeyOf(scope, id, context);
      write(scope, id, key, { height: currentHeight(scope, id, context, key) }, false);
    }
  };

  // A Kanban card is the Kanban's own canvas drawn at the card's context.
  const isCardRow = (scope, canvasId) => canvasId != null && scope.contractOf(canvasId)?.rowFit === 'card';

  // A Kanban card's bottom leaves out a component hidden on it, slot and all: whether a card shows a component is
  // decided per card (from cardData), while "Collapse when hidden" is one setting for every card. Only the bottom: the
  // components under a hidden one keep their place. Visibility is read here, for cards only.
  const cardBottom = (scope, sorted, tops, flows, context) => {
    let anyHidden = false;
    const shownFlowOf = (id) => {
      if (scope.isVisible(id, context)) return flows.get(id);
      anyHidden = true;
      return 0;
    };
    const bottom = contentBottom(sorted, tops, shownFlowOf);
    return { bottom, anyHidden };
  };

  // Places the widgets on one canvas and writes the ones that moved. Solved
  // once per pass: a container asking for its content's bottom gets the same
  // answer its canvas was written with.
  const solveCanvas = (scope, canvasId, context) => {
    const canvasKey = canvasKeyOf(scope, canvasId, context);
    if (solvedCanvases.has(canvasKey)) return solvedCanvases.get(canvasKey);

    const owner = scope.ownerOf(canvasId);
    if (owner && scope.contractOf(owner)?.content === 'flex') {
      placeFlexChildren(scope, canvasId, context);
      // No grid bottom: a FlexContainer's height comes from flexHeightOf.
      const result = { bottom: null };
      solvedCanvases.set(canvasKey, result);
      return result;
    }

    const boxes = [];
    const placed = []; // { id, key, height } of each box, to write after solving
    const flows = new Map(); // id → the room it takes: its height, or 0 when collapsed
    for (const id of scope.childrenOf(canvasId)) {
      const layout = scope.savedLayout(id);
      if (!layout) continue;
      const key = layoutKeyOf(scope, id, context);
      const height = currentHeight(scope, id, context, key);
      const collapsible = scope.isCollapsible(id, context);
      // Visibility is only read for a widget that collapses: it costs page lookups, and it changes nothing else here.
      flows.set(id, collapsible && !scope.isVisible(id, context) ? 0 : height);
      placed.push({ id, key, height });
      boxes.push({
        id,
        top: layout.top ?? 0,
        left: layout.left ?? 0,
        width: layout.width ?? 0,
        height: scope.savedHeight(id),
        collapsible,
        updatedAt: layout.updatedAt,
      });
    }

    const flowOf = (id) => flows.get(id);
    const { sorted, blockers } = arrangements.arrange(scope.components, arrangementKeyOf(canvasId), boxes);
    const tops = solveTops(sorted, blockers, flowOf);
    const result = isCardRow(scope, canvasId)
      ? cardBottom(scope, sorted, tops, flows, context)
      : { bottom: contentBottom(sorted, tops, flowOf) };
    const onRoot = canvasId == null;
    // An embedded module's root is drawn flush with the top of its instance. In the module editor (the module is the
    // main canvas) it stays where it is drawn.
    const pinsModuleRoot = onRoot && scope.moduleId !== 'canvas';
    for (const { id, key, height } of placed) {
      const top = pinsModuleRoot && scope.contractOf(id)?.moduleRoot ? 0 : tops.get(id);
      write(scope, id, key, { top, height }, onRoot);
    }

    solvedCanvases.set(canvasKey, result);
    return result;
  };

  // ── Sizing a container ────────────────────────────────────────────────────

  // A FlexContainer's height, laid out by flex rules (flexContainerHeight.js) from its children's heights in this
  // pass. Its children are handed over as layout overrides of their own, so the store's map is never copied.
  const flexHeightOf = (scope, id, context) => {
    const childHeights = {};
    for (const childId of scope.childrenOf(id)) {
      const key = layoutKeyOf(scope, childId, context);
      childHeights[key] = { height: currentHeight(scope, childId, context, key) };
    }
    return resolveFlexContainerHeight({
      componentId: id,
      currentLayout: scope.currentLayout,
      contextIndices: context,
      moduleId: scope.moduleId,
      currentPageComponents: scope.components,
      temporaryLayouts: childHeights,
      wrapperWidth: measureWidth(id, context, scope.moduleId),
      getResolvedComponent: scope.getResolvedComponent,
      getExposedPropertyForAdditionalActions: scope.getExposed,
      getContainerChildrenMapping: scope.childrenOf,
      calculateMoveableBoxHeightWithId: (childId, layout, styles) =>
        state.calculateMoveableBoxHeightWithId(childId, layout, styles, scope.moduleId),
    });
  };

  // A List view's rows in one context: each row's height (decided in this pass, else as last written, else not sized
  // yet), and the height to assume for a row not sized yet: what the row's components fill as drawn.
  const rowsOf = (scope, list, context, properties) => {
    const rowHeights = Array.from({ length: listviewRowCount(properties) }, (_, row) => {
      const rowKey = layoutKeyOf(scope, list, [...(context ?? []), row]);
      return heights.has(rowKey) ? heights.get(rowKey) : temporaryLayouts[rowKey]?.height;
    });
    let templateBottom = 0;
    for (const childId of scope.childrenOf(list)) {
      const layout = scope.savedLayout(childId);
      if (layout) templateBottom = Math.max(templateBottom, (layout.top ?? 0) + (layout.height ?? 0));
    }
    const savedHeight = scope.savedHeight(list);
    return { rowHeights, fallbackRowHeight: listviewFallbackRowHeight({ templateBottom, properties, savedHeight }) };
  };

  // A row has been solved: its height is written under the list's key at the row. Only the height: the list draws
  // its rows itself. A pack list's host sizes its rows itself.
  const sizeRow = (scope, list, rowContext, { bottom: contentBottom, anyHidden }) => {
    const { rowFit } = scope.contractOf(list);
    if (rowFit === 'host') return;
    const type = scope.typeOf(list);
    const properties = scope.getResolvedComponent(list, outerContextOf(rowContext))?.properties;
    const savedHeight = scope.savedHeight(list);

    let fitted, setHeight;
    if (rowFit) {
      // A UI 2.0 row or card: its components plus 8, never below its Row (card) height (containerHeight.js).
      fitted = ui2RowHeight({ componentType: type, properties, contentBottom, anyHidden });
      setHeight = ui2RowFloor(type, properties);
    } else {
      // A native List view row: its content's bottom (containerHeight.js).
      fitted = listviewRowHeight({ contentBottom, properties, savedHeight });
      setHeight = properties?.rowHeight ?? savedHeight;
    }
    // Whole grid rows (D9), unless it is the row height the author set.
    const height = toGridRows(fitted, setHeight);
    const rowKey = layoutKeyOf(scope, list, rowContext);
    heights.set(rowKey, height);
    if (temporaryLayouts[rowKey]?.height !== height) patch[rowKey] = { height };
  };

  // How tall a container is drawn (containerHeight.js). Its content is only measured if that decides the height.
  const containerHeight = (scope, id, context, key) => {
    const contract = scope.contractOf(id);
    const properties = scope.getResolvedComponent(id, context)?.properties ?? {};
    const currentTab = contract.contentSlot === 'activeTab' ? scope.currentTabOf(id, context) : undefined;
    const contentSlot = getContentSlotId({ componentId: id, contract, properties, currentTab });
    return resolveContainerHeight({
      componentType: scope.typeOf(id),
      properties,
      savedHeight: scope.savedHeight(id),
      visible: scope.isVisible(id, context),
      isExpanded: contract.followsExpansion ? scope.getExposed(id, context, 'isExpanded') : undefined,
      // A List view drawn in an outer list's row fits its rows both ways.
      isNestedInRow: context !== null,
      jsonSchemaForm: scope.isJsonSchemaForm(id),
      content: {
        gridBottom: () => solveCanvas(scope, contentSlot, context).bottom,
        rows: () => rowsOf(scope, id, context, properties),
        flexHeight: () => flexHeightOf(scope, id, context),
        // A Form generated from a JSON schema draws its own fields, so it is measured like a leaf.
        jsonSchemaHeight: () => (measured.has(key) ? measured.get(key) : drawnHeight(scope, id, key)),
      },
    });
  };

  // ── Running work ──────────────────────────────────────────────────────────

  // A widget: decide its height, then its canvas if that could have moved.
  const runWidget = ({ scope, id, context, asked }) => {
    if (!isPlaced(scope, id, context)) return;
    const key = layoutKeyOf(scope, id, context);
    // A container not resolved yet (a pass while the editor loads) can't tell if it sizes to its content, so it keeps
    // its drawn height, like a leaf, until it is.
    const contract = scope.getResolvedComponent(id, context) ? scope.contractOf(id) : null;

    // A modal's body is drawn over the page and sized from its content. Its box on the canvas is its trigger.
    if (contract?.portal) writeBody(scope, id, context, containerHeight(scope, id, context, key));

    // A container sized from its content takes whole grid rows (D9), unless it is at the height it was drawn at.
    // Everything else is sized like a leaf, already in whole rows (moduleScope.knownHeight): a modal's trigger, and a
    // list whose own code draws its rows.
    const sizedFromContent = contract && !contract.portal && !contract.measured;
    const height = sizedFromContent
      ? toGridRows(containerHeight(scope, id, context, key), scope.savedHeight(id))
      : leafHeight(scope, id, context, key);
    heights.set(key, height);

    // A widget that was asked about may take different room at the same height (it collapsed), so its canvas is
    // always solved. One reached from inside only matters if its height changed.
    if (asked || height !== drawnHeight(scope, id, key)) {
      queueCanvas(scope, scope.components[id].component?.parent, context, scope.depthOf(id));
    }
  };

  // A canvas: place its widgets, then size the container it belongs to. A List view's canvas is one of its rows: the
  // row is sized, then the list in its own context.
  const runCanvas = ({ scope, canvasId, context }) => {
    const solved = solveCanvas(scope, canvasId, context);
    const owner = scope.ownerOf(canvasId);
    if (!owner) return;
    if (scope.isRowCanvas(canvasId)) {
      sizeRow(scope, owner, context, solved);
      queueWidget(scope, owner, outerContextOf(context), false);
    } else {
      queueWidget(scope, owner, context, false);
    }
  };

  // ── Entry points ──────────────────────────────────────────────────────────

  return {
    request({ id, contextIndices, moduleId = 'canvas', height }) {
      const scope = scopeOf(moduleId);
      const context = normalizeLayoutContext(contextIndices);
      if (height !== undefined) measured.set(layoutKeyOf(scope, id, context), height);
      if (isRowOf(scope, id, context)) queueCanvas(scope, id, context, scope.depthOf(id) + 1);
      else queueWidget(scope, id, context, true);
    },
    // Every canvas on the module's page, after a saved layout changed: what moved is not known, so all of it is
    // placed again. Each owner is then sized as usual.
    requestModule(moduleId) {
      const scope = scopeOf(moduleId);
      for (const canvasId of scope.canvases()) {
        if (canvasId != null && !scope.ownerOf(canvasId)) continue; // its container is not on the page
        // A canvas is drawn wherever the widgets on it are: once per row inside a List view.
        const onIt = scope.childrenOf(canvasId)[0];
        for (const context of contextsOf(scope, onIt)) queueCanvas(scope, canvasId, context, scope.depthOf(onIt));
      }
    },
    run() {
      queue.drain((item) => {
        // One widget failing must not lose the rest of the pass; flushDynamicHeight decides what a failure means.
        try {
          if (item.kind === 'widget') runWidget(item);
          else runCanvas(item);
        } catch (error) {
          failures.push({ item, error });
        }
      });
      return { patch, solvedCanvases: [...solvedCanvases.keys()], rootMoved, failures };
    },
  };
};

/**
 * Runs one pass and writes its result to the store.
 *
 * @param {() => object} getState  the App Builder store's getState
 * @param {object} options
 * @param {Array<{id: string, contextIndices?: Array<number>|null, moduleId?: string, height?: number}>} [options.changes]
 *   widgets whose height may have changed: with `height` when the browser measured it, without when something else
 *   changed (its visibility, its properties)
 * @param {Array<string>} [options.fullModules]  modules whose saved layout changed: every canvas on their page is
 *   placed again
 * @param {(id: string, contextIndices: Array<number>|null, moduleId: string) => number|null} [options.measureWidth]
 *   a FlexContainer's drawn width (padding included, border excluded), or null when unknown
 * @param {(moduleId: string, error: Error) => void} [options.onError]  in production, called once per module a
 *   widget failed in (outside production the pass throws instead)
 * @returns {{patch: object, solvedCanvases: Array<string>}}  what was written (layout key → { top, height }), and the
 *   canvases solved, innermost first
 */
export const flushDynamicHeight = (
  getState,
  { changes = [], fullModules = [], measureWidth = () => null, onError } = {}
) => {
  const pass = createPass(getState(), { measureWidth });
  for (const change of changes) pass.request(change);
  for (const moduleId of fullModules) pass.requestModule(moduleId);
  const { patch, solvedCanvases, rootMoved, failures } = pass.run();

  if (failures.length > 0 && !isProduction()) throw failures[0].error;

  if (Object.keys(patch).length > 0) {
    getState().setTemporaryLayouts(patch);
    // The canvas's own height follows its lowest widget; it reads it again on this signal.
    if (rootMoved) getState().incrementCanvasUpdater();
  }

  const failedModules = new Map(); // moduleId → its first failure
  for (const { item, error } of failures) {
    console.error('dynamic height: could not size', item.id ?? item.canvasId, error);
    if (!failedModules.has(item.scope.moduleId)) failedModules.set(item.scope.moduleId, error);
  }
  for (const [moduleId, error] of failedModules) onError?.(moduleId, error);

  return { patch, solvedCanvases };
};
