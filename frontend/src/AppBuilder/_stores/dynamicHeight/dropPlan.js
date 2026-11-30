import { GRID_HEIGHT } from '@/AppBuilder/AppCanvas/appCanvasConstants';
import { getDynamicLayoutKey } from './layoutKeys';
import { createModuleScope } from './moduleScope';
import { savedTopFor } from './placement';
import { blockersAt, sortBoxes, topFromBlockers } from './solver';

// ─────────────────────────────────────────────────────────────────────────────
// A widget dropped on a dynamic height canvas (decisions D2, D4, D5).
//
// The editor draws what the released app draws, so a drop is saved at the top
// that draws the widget where it was let go (placement.js), not at that drawn
// top itself, which a grown widget above it would push further down.
//
// A move changes nothing but the widget moved:
//   - it is saved at the height it is drawn at (D2), so it pushes nothing where
//     it lands;
//   - every other widget whose drawn top the move would change is saved where it
//     is drawn (D4): the ones the moved widget was pushing, and the ones under
//     the spot it lands on.
//
// Only grid canvases: a List view's rows and a FlexContainer place their
// children by their own rules. Widgets kept in place are those of the canvas the
// widget lands on, and of the one it left when that is the same canvas or the
// widget left it; undo replays a step with one parent for all its layouts, so
// widgets of the canvas it lands on are only kept in place when it stays in its
// canvas (review note 28).
// ─────────────────────────────────────────────────────────────────────────────

// The dropped widget is the most recently positioned one (compareBoxes), as setComponentLayout marks it.
const NEWEST = '9999-12-31T23:59:59.999Z';

const isGridCanvas = (scope, canvasId) => {
  if (canvasId == null) return true;
  const content = scope.contractOf(scope.ownerOf(canvasId))?.content;
  return content !== 'flex' && content !== 'rows';
};

// Saved tops that keep every widget of one canvas (but `movedId`) where it is drawn now, given `boxes` as they will
// be saved. In saved order, so each widget's blockers are already where they will stay.
const keepDrawn = (boxes, drawnTop, flowOf, movedId) => {
  const keep = {};
  const current = boxes.map((box) => ({ ...box }));
  const tops = new Map(current.map((box) => [box.id, drawnTop(box.id)]));
  for (const box of sortBoxes(current)) {
    if (box.id === movedId) continue;
    const others = sortBoxes(current.filter((other) => other.id !== box.id));
    const wouldDraw = topFromBlockers(box, blockersAt(others, box), tops, flowOf);
    if (wouldDraw === tops.get(box.id)) continue;
    const { savedTop } = savedTopFor({ boxes: current, tops, flowOf, box, visibleTop: tops.get(box.id) });
    box.top = savedTop;
    keep[box.id] = savedTop;
  }
  return keep;
};

// What a drop on one module reads: each widget's saved box, and where and how tall it is drawn now.
const dropContext = (state, moduleId, id) => {
  const scope = createModuleScope(state, moduleId, state.currentLayout);
  const temporaryLayouts = state.temporaryLayouts ?? {};
  const drawn = (widgetId) => temporaryLayouts[getDynamicLayoutKey(widgetId, null, '', moduleId)];
  const savedOf = (widgetId) => scope.savedLayout(widgetId) ?? {};
  const drawnTopOf = (widgetId) => drawn(widgetId)?.top ?? savedOf(widgetId).top ?? 0;
  const drawnHeightOf = (widgetId) => drawn(widgetId)?.height ?? scope.savedHeight(widgetId);
  const boxOf = (widgetId) => {
    const layout = savedOf(widgetId);
    return {
      id: widgetId,
      top: layout.top ?? 0,
      left: layout.left ?? 0,
      width: layout.width ?? 0,
      height: scope.savedHeight(widgetId),
      updatedAt: layout.updatedAt,
    };
  };
  // A canvas's widgets but the dropped one.
  const boxesOf = (canvasId) =>
    scope
      .childrenOf(canvasId)
      .filter((widgetId) => widgetId !== id && scope.savedLayout(widgetId))
      .map(boxOf);
  // Where the dropped widget lands on `canvasId`, and the widgets already there.
  const land = (canvasId, { left, width, visibleTop }) => {
    const others = boxesOf(canvasId);
    const landing = savedTopFor({
      boxes: others,
      tops: new Map(others.map((box) => [box.id, drawnTopOf(box.id)])),
      flowOf: drawnHeightOf,
      box: { id, left, width },
      visibleTop,
      step: GRID_HEIGHT,
    });
    return { ...landing, others };
  };
  return { scope, drawnTopOf, drawnHeightOf, boxesOf, land };
};

/**
 * Where the drag preview shows a widget dragged over a grid canvas: where it will land if let go there. That is where
 * it is dragged, but over a grown widget's top band, where no drop can stay (D5).
 *
 * @param {object} state  the store's state
 * @param {object} drop  as for planGridDrop
 * @returns {number | null}  the top it is drawn at, in the canvas; null where the canvas is not a grid
 */
export const landingTopFor = (state, { moduleId = 'canvas', id, parent, left, width, visibleTop }) => {
  const context = dropContext(state, moduleId, id);
  if (!isGridCanvas(context.scope, parent ?? null)) return null;
  return context.land(parent ?? null, { left, width, visibleTop }).renderedTop;
};

/**
 * Where a widget dropped on a grid canvas is saved, and which others are saved with it to stay where they are drawn.
 *
 * @param {object} state  the store's state
 * @param {object} drop
 * @param {string} [drop.moduleId]
 * @param {string} drop.id  the dropped widget
 * @param {string | null} drop.parent  the canvas it lands on: null for the page, else its container's slot
 * @param {number} drop.left  its new left, in columns
 * @param {number} drop.width  its new width, in columns
 * @param {number} drop.visibleTop  where its top was let go, in the canvas, on a grid row
 * @returns {{ top: number, height: number, renderedTop: number, keepInPlace: Object<string, number> } | null}  null
 *   where the canvas is not a grid
 */
export const planGridDrop = (state, { moduleId = 'canvas', id, parent, left, width, visibleTop }) => {
  const { scope, drawnTopOf, drawnHeightOf, boxesOf, land } = dropContext(state, moduleId, id);
  const toCanvas = parent ?? null;
  if (!isGridCanvas(scope, toCanvas)) return null;
  const fromCanvas = scope.components[id]?.component?.parent ?? null;

  // Where it is saved, and at what height: the one it is drawn at, never below the one it was saved at (D2).
  const { savedTop, renderedTop, others } = land(toCanvas, { left, width, visibleTop });
  const height = Math.max(scope.savedHeight(id), drawnHeightOf(id));

  // Everything else stays where it is drawn (D4).
  const moved = { id, top: savedTop, left, width, height, updatedAt: NEWEST };
  const drawnTop = (widgetId) => (widgetId === id ? renderedTop : drawnTopOf(widgetId));
  const flowOf = (widgetId) => (widgetId === id ? height : drawnHeightOf(widgetId));
  const keepInPlace =
    fromCanvas === toCanvas
      ? keepDrawn([...others, moved], drawnTop, flowOf, id)
      : keepDrawn(boxesOf(fromCanvas), drawnTop, flowOf, id);

  return { top: savedTop, height, renderedTop, keepInPlace };
};

/**
 * Where a widget resized by its edge on a grid canvas is saved (decisions D3, D4). The dragged height is saved and acts
 * as its minimum; the box is drawn at the larger of it and the content the widget has grown to, so it never scrolls.
 * Every other widget is saved where it is drawn: a box dragged taller covers what is below it, as resizing a static
 * widget does.
 *
 * @param {object} state  the store's state
 * @param {object} resize
 * @param {string} [resize.moduleId]
 * @param {string} resize.id  the resized widget
 * @param {number} resize.left  its left after the resize, in columns
 * @param {number} resize.width  its width after the resize, in columns
 * @param {number} resize.visibleTop  where its top edge is drawn after the resize, on a grid row
 * @param {number} resize.height  the height it was dragged to, on a grid row
 * @returns {{ top: number, height: number, renderedTop: number, keepInPlace: Object<string, number> } | null}  null
 *   where the canvas is not a grid
 */
export const planGridResize = (state, { moduleId = 'canvas', id, left, width, visibleTop, height }) => {
  const { scope, drawnTopOf, drawnHeightOf, boxesOf, land } = dropContext(state, moduleId, id);
  const canvas = scope.components[id]?.component?.parent ?? null;
  if (!isGridCanvas(scope, canvas)) return null;

  // Where it is saved: where it was when only the bottom edge moved, else the top that draws the dragged top edge.
  const unmoved = visibleTop === drawnTopOf(id);
  const { savedTop, renderedTop } = unmoved
    ? { savedTop: scope.savedLayout(id)?.top ?? 0, renderedTop: visibleTop }
    : land(canvas, { left, width, visibleTop });

  // How tall it is drawn: never below the content it has grown to (a widget drawn at its saved height has not grown).
  const grownTo = drawnHeightOf(id) > scope.savedHeight(id) ? drawnHeightOf(id) : 0;
  const drawnHeight = Math.max(height, grownTo);

  const resized = { id, top: savedTop, left, width, height, updatedAt: NEWEST };
  const keepInPlace = keepDrawn(
    [...boxesOf(canvas), resized],
    (widgetId) => (widgetId === id ? renderedTop : drawnTopOf(widgetId)),
    (widgetId) => (widgetId === id ? drawnHeight : drawnHeightOf(widgetId)),
    id
  );
  return { top: savedTop, height, renderedTop, keepInPlace };
};

/**
 * Where a widget is drawn now, in its canvas: where dynamic height placed it, else its saved layout.
 * @returns {{ top: number, height: number } | null}  null for a widget not on the page
 */
export const drawnLayoutFor = (state, id, moduleId = 'canvas') => {
  const saved = state.getCurrentPageComponents(moduleId)?.[id]?.layouts?.[state.currentLayout];
  const drawn = state.temporaryLayouts?.[getDynamicLayoutKey(id, null, '', moduleId)];
  if (!saved && !drawn) return null;
  return { top: drawn?.top ?? saved?.top ?? 0, height: drawn?.height ?? saved?.height ?? 0 };
};

/**
 * Where a widget that is not on the page yet (added, pasted, duplicated) is saved to be drawn at `visibleTop`, as a
 * drop is: under a grown widget that is not the drawn top itself.
 *
 * @param {object} state  the store's state
 * @param {object} widget  `id` (its new id), `parent`, `left`, `width`, `visibleTop`, and `moduleId`, as for a drop
 * @returns {{ savedTop: number, renderedTop: number } | null}  null where the canvas is not a grid
 */
export const savedTopForNewWidget = (state, { moduleId = 'canvas', id, parent, left, width, visibleTop }) => {
  const context = dropContext(state, moduleId, id);
  if (!isGridCanvas(context.scope, parent ?? null)) return null;
  const { savedTop, renderedTop } = context.land(parent ?? null, { left, width, visibleTop });
  return { savedTop, renderedTop };
};
