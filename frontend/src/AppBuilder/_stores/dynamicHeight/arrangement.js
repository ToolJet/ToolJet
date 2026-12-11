import { buildBlockers, sortBoxes } from './solver';

// ─────────────────────────────────────────────────────────────────────────────
// A canvas's arrangement, kept between passes to save work.
//
// Placing a canvas has two steps (solver.js):
//   1. the arrangement: the widgets in saved order, and which one can push
//      which. Slow (a sort, then a sweep over every column), and it depends
//      only on saved layouts.
//   2. the tops: where each widget is drawn for this pass's heights. Fast.
//
// Step 1 is kept per page and canvas, and reused while every widget has the
// same saved inputs (compared field by field, which is cheap). An edited page
// is a new components object, so it starts with nothing kept.
// ─────────────────────────────────────────────────────────────────────────────

// Every input the arrangement is built from (solver.js reads these and nothing else).
const sameBox = (a, b) =>
  a.id === b.id &&
  a.top === b.top &&
  a.left === b.left &&
  a.width === b.width &&
  a.height === b.height &&
  a.collapsible === b.collapsible &&
  a.updatedAt === b.updatedAt;

const sameBoxes = (a, b) => a.length === b.length && a.every((box, index) => sameBox(box, b[index]));

export const createArrangementCache = () => {
  // A page's components object → its arrangements (canvas key → { boxes, sorted, blockers }).
  // A WeakMap, so a page's arrangements are dropped once the page object is no longer used.
  const arrangementsByPage = new WeakMap();

  /**
   * The canvas's boxes in saved order and their blockers (solver.js), built again only when a box changed.
   *
   * @param {object} page  the page's components object: a new one after every edit
   * @param {string} canvasKey  which canvas on the page
   * @param {Array<object>} boxes  the canvas's boxes, in a stable order (the page's)
   */
  const arrange = (page, canvasKey, boxes) => {
    let arrangementsByCanvas = arrangementsByPage.get(page);
    if (!arrangementsByCanvas) {
      arrangementsByCanvas = new Map();
      arrangementsByPage.set(page, arrangementsByCanvas);
    }
    const cached = arrangementsByCanvas.get(canvasKey);
    if (cached && sameBoxes(cached.boxes, boxes)) return cached;

    const sorted = sortBoxes(boxes);
    const arrangement = { boxes, sorted, blockers: buildBlockers(sorted) };
    arrangementsByCanvas.set(canvasKey, arrangement);
    return arrangement;
  };

  return { arrange };
};
