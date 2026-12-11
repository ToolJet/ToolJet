import { GRID_HEIGHT } from '@/AppBuilder/AppCanvas/appCanvasConstants';
import { getDynamicLayoutKey } from './layoutKeys';
import { createModuleScope } from './moduleScope';
import { savedTopFor } from './placement';
import { buildBlockersForComponent, sortBoxes, topFromBlockers } from './solver';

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
// A group lands as one (C9): each widget where it was let go, at the height it
// is drawn at, so the gaps between them stay as they are drawn. Where one of them
// can only land below a grown widget's top band (D5), the whole group moves that
// much lower.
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

// Saved tops that keep every widget of one canvas (but the `moved` ones) where it is drawn now, given `boxes` as they
// will be saved. In saved order, so each widget's blockers are already where they will stay.
const keepDrawn = (boxes, drawnTop, flowOf, moved) => {
  const keep = {};
  const current = boxes.map((box) => ({ ...box }));
  const tops = new Map(current.map((box) => [box.id, drawnTop(box.id)]));
  for (const box of sortBoxes(current)) {
    if (moved.has(box.id)) continue;
    const others = sortBoxes(current.filter((other) => other.id !== box.id));
    const wouldDraw = topFromBlockers(box, buildBlockersForComponent(others, box), tops, flowOf);
    if (wouldDraw === tops.get(box.id)) continue;
    const { savedTop } = savedTopFor({ boxes: current, tops, flowOf, box, visibleTop: tops.get(box.id) });
    box.top = savedTop;
    keep[box.id] = savedTop;
  }
  return keep;
};

// What a drop on one module reads: each widget's saved box, and where and how tall it is drawn now. `ids` are the
// widgets dropped.
const dropContext = (state, moduleId, ids) => {
  const dropped = new Set(ids);
  const scope = createModuleScope(state, moduleId, state.currentLayout);
  const temporaryLayouts = state.temporaryLayouts ?? {};
  const drawn = (widgetId) => temporaryLayouts[getDynamicLayoutKey(widgetId, null, moduleId)];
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
  // A canvas's widgets but the dropped ones.
  const boxesOf = (canvasId) =>
    scope
      .childrenOf(canvasId)
      .filter((widgetId) => !dropped.has(widgetId) && scope.savedLayout(widgetId))
      .map(boxOf);
  // Where one dropped widget, `id`, lands on `canvasId`, and the widgets already there.
  const land = (canvasId, { id, left, width, visibleTop }) => {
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
  const context = dropContext(state, moduleId, [id]);
  if (!isGridCanvas(context.scope, parent ?? null)) return null;
  return context.land(parent ?? null, { id, left, width, visibleTop }).renderedTop;
};

/**
 * Where widgets dropped together on a grid canvas are saved, and which others are saved with them to stay where they are
 * drawn. One widget is a group of one.
 *
 * @param {object} state  the store's state
 * @param {object} drop
 * @param {string} [drop.moduleId]
 * @param {string | null} drop.parent  the canvas they land on: null for the page, else its container's slot
 * @param {Array<{ id: string, left: number, width: number, visibleTop: number, height?: number }>} drop.widgets  each
 *   one's new left and width, in columns, and where its top was let go, in the canvas, on a grid row; `height` for one
 *   not on the page yet (a pasted copy)
 * @returns {{ layouts: Object<string, { top: number, height: number, renderedTop: number }>,
 *   keepInPlace: Object<string, number> } | null}  null where the canvas is not a grid
 */
export const planGroupDrop = (state, { moduleId = 'canvas', parent, widgets }) => {
  const ids = widgets.map((widget) => widget.id);
  const { scope, drawnTopOf, drawnHeightOf, boxesOf } = dropContext(state, moduleId, ids);
  const toCanvas = parent ?? null;
  if (!isGridCanvas(scope, toCanvas)) return null;

  // Each is saved at the height it is drawn at, never below the one it was saved at (D2).
  const heights = new Map(
    widgets.map(({ id, height }) => [id, height ?? Math.max(scope.savedHeight(id), drawnHeightOf(id))])
  );
  const flowOf = (id) => heights.get(id) ?? drawnHeightOf(id);
  const others = boxesOf(toCanvas);
  // Top to bottom, so each lands with the ones above it already where they land.
  const order = [...widgets].sort((a, b) => a.visibleTop - b.visibleTop || a.left - b.left);

  // Lands the group `shift` px below where it was let go.
  const landAll = (shift) => {
    const placed = [];
    const tops = new Map(others.map((box) => [box.id, drawnTopOf(box.id)]));
    const layouts = {};
    for (const { id, left, width, visibleTop } of order) {
      const { savedTop, renderedTop } = savedTopFor({
        boxes: [...others, ...placed],
        tops,
        flowOf,
        box: { id, left, width },
        visibleTop: visibleTop + shift,
        step: GRID_HEIGHT,
      });
      placed.push({ id, top: savedTop, left, width, height: heights.get(id), updatedAt: NEWEST });
      tops.set(id, renderedTop);
      layouts[id] = { top: savedTop, height: heights.get(id), renderedTop };
    }
    return { placed, tops, layouts };
  };

  // Where one of them can only land lower (a grown widget's top band, D5), the whole group goes that much lower, so its
  // gaps stay. Each try lands at least one more of them where it was let go, so this ends within one try per widget.
  let shift = 0;
  let landed = landAll(shift);
  for (let tries = 0; tries < order.length; tries++) {
    const lower = Math.max(...order.map(({ id, visibleTop }) => landed.layouts[id].renderedTop - visibleTop - shift));
    if (lower <= 0) break;
    shift += lower;
    landed = landAll(shift);
  }

  // Everything else stays where it is drawn (D4): on the canvas they land on when none of them leaves its canvas,
  // otherwise on the ones they leave (review note 28).
  const moved = new Set(ids);
  const drawnTop = (id) => landed.tops.get(id) ?? drawnTopOf(id);
  const fromCanvases = new Set(ids.map((id) => scope.components[id]?.component?.parent ?? null));
  const keepInPlace =
    fromCanvases.size === 1 && fromCanvases.has(toCanvas)
      ? keepDrawn([...others, ...landed.placed], drawnTop, flowOf, moved)
      : Object.assign(
          {},
          ...[...fromCanvases]
            .filter((canvasId) => canvasId !== toCanvas)
            .map((canvasId) => keepDrawn(boxesOf(canvasId), drawnTop, flowOf, moved))
        );

  return { layouts: landed.layouts, keepInPlace };
};

/**
 * Where one widget dropped on a grid canvas is saved, and which others are saved with it to stay where they are drawn.
 *
 * @param {object} state  the store's state
 * @param {object} drop  `moduleId`, `parent`, and the widget's `id`, `left`, `width` and `visibleTop`, as for
 *   planGroupDrop
 * @returns {{ top: number, height: number, renderedTop: number, keepInPlace: Object<string, number> } | null}  null
 *   where the canvas is not a grid
 */
export const planGridDrop = (state, { moduleId = 'canvas', id, parent, left, width, visibleTop }) => {
  const plan = planGroupDrop(state, { moduleId, parent, widgets: [{ id, left, width, visibleTop }] });
  return plan && { ...plan.layouts[id], keepInPlace: plan.keepInPlace };
};

/**
 * Where widgets resized together on a grid canvas are saved (decisions D3, D4). Each one's dragged height is saved and
 * acts as its minimum; it is drawn at the larger of it and the content it has grown to, so it never scrolls. Every other
 * widget is saved where it is drawn: a box dragged taller covers what is below it, as resizing a static widget does.
 * One widget is a group of one.
 *
 * @param {object} state  the store's state
 * @param {object} resize
 * @param {string} [resize.moduleId]
 * @param {Array<{ id: string, left: number, width: number, visibleTop: number, height?: number }>} resize.widgets
 *   each one's left and width after the resize, in columns; where its top edge is drawn after it, on a grid row; and
 *   the height it was dragged to, on a grid row, or none when only its width changed (its saved height stays)
 * @returns {{ layouts: Object<string, { top: number, height: number, renderedTop: number }>,
 *   keepInPlace: Object<string, number> } | null}  null where the canvas is not a grid
 */
export const planGroupResize = (state, { moduleId = 'canvas', widgets }) => {
  const ids = widgets.map((widget) => widget.id);
  const { scope, drawnTopOf, drawnHeightOf, boxesOf } = dropContext(state, moduleId, ids);
  const canvas = scope.components[ids[0]]?.component?.parent ?? null;
  if (!isGridCanvas(scope, canvas)) return null;

  // The height each is saved at, and the one it is drawn at: never below the content it has grown to (a widget drawn
  // at its saved height has not grown).
  const heights = new Map(widgets.map(({ id, height }) => [id, height ?? scope.savedHeight(id)]));
  const grownTo = (id) => (drawnHeightOf(id) > scope.savedHeight(id) ? drawnHeightOf(id) : 0);
  const flowOf = (id) => (heights.has(id) ? Math.max(heights.get(id), grownTo(id)) : drawnHeightOf(id));

  const others = boxesOf(canvas);
  const tops = new Map(others.map((box) => [box.id, drawnTopOf(box.id)]));
  const placed = [];
  const layouts = {};
  // Top to bottom, so each lands with the ones above it already where they land.
  const order = [...widgets].sort((a, b) => a.visibleTop - b.visibleTop || a.left - b.left);
  for (const { id, left, width, visibleTop } of order) {
    // Where it was when its top edge did not move, else the top that draws the dragged top edge.
    const { savedTop, renderedTop } =
      visibleTop === drawnTopOf(id)
        ? { savedTop: scope.savedLayout(id)?.top ?? 0, renderedTop: visibleTop }
        : savedTopFor({
            boxes: [...others, ...placed],
            tops,
            flowOf,
            box: { id, left, width },
            visibleTop,
            step: GRID_HEIGHT,
          });
    placed.push({ id, top: savedTop, left, width, height: heights.get(id), updatedAt: NEWEST });
    tops.set(id, renderedTop);
    layouts[id] = { top: savedTop, height: heights.get(id), renderedTop };
  }

  const keepInPlace = keepDrawn([...others, ...placed], (id) => tops.get(id) ?? drawnTopOf(id), flowOf, new Set(ids));
  return { layouts, keepInPlace };
};

/**
 * Where one widget resized by its edge on a grid canvas is saved, as planGroupResize.
 *
 * @param {object} state  the store's state
 * @param {object} resize  `moduleId`, and the widget's `id`, `left`, `width`, `visibleTop` and `height`, as for
 *   planGroupResize
 * @returns {{ top: number, height: number, renderedTop: number, keepInPlace: Object<string, number> } | null}  null
 *   where the canvas is not a grid
 */
export const planGridResize = (state, { moduleId = 'canvas', id, left, width, visibleTop, height }) => {
  const plan = planGroupResize(state, { moduleId, widgets: [{ id, left, width, visibleTop, height }] });
  return plan && { ...plan.layouts[id], keepInPlace: plan.keepInPlace };
};

/**
 * Which widgets are saved where they are drawn when widgets are deleted (decision D4): those a deleted widget was
 * pushing would otherwise move up by its growth. Written in the same undo step as the delete, so undo puts them back.
 *
 * @param {object} state  the store's state
 * @param {object} deletion
 * @param {string} [deletion.moduleId]
 * @param {string[]} deletion.ids  every widget deleted, children of deleted containers included
 * @returns {Object<string, number>}  each widget kept in place, and the saved top that keeps it there
 */
export const keepInPlaceOnDelete = (state, { moduleId = 'canvas', ids }) => {
  const { scope, drawnTopOf, drawnHeightOf, boxesOf } = dropContext(state, moduleId, ids);
  const deleted = new Set(ids);
  const canvases = new Set(ids.map((id) => scope.components[id]?.component?.parent ?? null));
  return Object.assign(
    {},
    ...[...canvases]
      .filter((canvasId) => isGridCanvas(scope, canvasId))
      .map((canvasId) => keepDrawn(boxesOf(canvasId), drawnTopOf, drawnHeightOf, deleted))
  );
};

/**
 * Where a widget is drawn now, in its canvas: where dynamic height placed it, else its saved layout.
 * @returns {{ top: number, height: number } | null}  null for a widget not on the page
 */
export const drawnLayoutFor = (state, id, moduleId = 'canvas') => {
  const saved = state.getCurrentPageComponents(moduleId)?.[id]?.layouts?.[state.currentLayout];
  const drawn = state.temporaryLayouts?.[getDynamicLayoutKey(id, null, moduleId)];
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
  const context = dropContext(state, moduleId, [id]);
  if (!isGridCanvas(context.scope, parent ?? null)) return null;
  const { savedTop, renderedTop } = context.land(parent ?? null, { id, left, width, visibleTop });
  return { savedTop, renderedTop };
};
