import { buildBlockersForComponent, sortBoxes, topFromBlockers } from './solver';

// ─────────────────────────────────────────────────────────────────────────────
// Where a dropped widget is saved: the solver backwards.
//
// The solver draws a widget at its saved top plus the largest push of the
// widgets above it (solver.js). A drop gives the drawn top, so the saved top is
// found by asking the solver: the lowest saved top that draws the widget at or
// below where it was dropped. Lowering a saved top never draws a widget lower,
// so that top is found by halving the range.
//
// Usually it draws exactly where it was dropped. Over a grown widget's top band
// (as tall as its growth) nothing can: any saved top under it draws at least its
// growth below its top. The widget then lands at the first spot that works, below
// the band (decision D5), and `renderedTop` says where.
// ─────────────────────────────────────────────────────────────────────────────

// Sorts after any widget saved at the same spot, as the dropped widget will once it is saved (it is the most recently
// positioned one: compareBoxes).
const NEWEST = '9999-12-31T23:59:59.999Z';

/**
 * @param {object} options
 * @param {Array<object>} options.boxes  the container's saved boxes (solver.js); the dropped widget, if among them, is
 *   left out: where it was does not push where it goes
 * @param {Map<string, number>} options.tops  where each of them is drawn now
 * @param {(id: string) => number} options.flowOf  how tall each of them is drawn now
 * @param {object} options.box  the dropped widget: `id`, `left`, `width`
 * @param {number} options.visibleTop  where its top was dropped, in the container
 * @param {number} [options.step]  saved tops are kept on multiples of this (a grid row)
 * @returns {{ savedTop: number, renderedTop: number }}
 */
export const savedTopFor = ({ boxes, tops, flowOf, box, visibleTop, step = 1 }) => {
  const others = sortBoxes(boxes.filter((other) => other.id !== box.id));
  const drawnAt = (savedTop) => {
    const candidate = { ...box, top: savedTop, updatedAt: NEWEST };
    return topFromBlockers(candidate, buildBlockersForComponent(others, candidate), tops, flowOf);
  };

  // A widget above that draws shorter than saved lets what is under it rise, so the saved top can be below the drop;
  // never by more than the most any of them rises.
  let rise = 0;
  for (const other of others) rise = Math.max(rise, other.top + other.height - (tops.get(other.id) + flowOf(other.id)));

  // The lowest saved top, in steps, that draws at or below the drop.
  let low = 0;
  let high = Math.ceil(Math.max(0, visibleTop + rise) / step);
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (drawnAt(middle * step) >= visibleTop) high = middle;
    else low = middle + 1;
  }
  const savedTop = low * step;
  return { savedTop, renderedTop: drawnAt(savedTop) };
};
