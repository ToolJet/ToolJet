import { NO_OF_GRIDS } from '@/AppBuilder/AppCanvas/appCanvasConstants';

// ─────────────────────────────────────────────────────────────────────────────
// Dynamic height solver: pure, no DOM, no store.
//
// It answers one question for one container: given each widget's saved layout
// and the height it renders at right now, where is each widget drawn?
//
// A box is one widget's SAVED layout in that container: { id, top, left, width, height, collapsible?, updatedAt? }
// `left`/`width` are grid columns, `top`/`height` are px. `height` is the height the builder drew.
// `collapsible` marks a widget with "Collapse when hidden" on.
// ─────────────────────────────────────────────────────────────────────────────

// A saved date as a timestamp, or null when there is none.
const getTimestamp = (value) => (value ? new Date(value).getTime() : null);

// Arrange widgets in order: top to bottom, then left to right.
// Widgets on the same spot keep the order they were positioned in (the latest is drawn below the others), then the id.
// Ids compare by code point so the order never depends on the viewer's locale.
export const compareBoxes = (a, b) => {
  if (a.top !== b.top) return a.top - b.top;
  if (a.left !== b.left) return a.left - b.left;

  const aTime = getTimestamp(a.updatedAt);
  const bTime = getTimestamp(b.updatedAt);
  if (aTime !== null && bTime !== null && aTime !== bTime) return aTime - bTime;

  const aId = String(a.id);
  const bId = String(b.id);
  if (aId === bId) return 0;
  return aId < bId ? -1 : 1;
};

// A sorted copy; the caller's list is left as it was.
export const sortBoxes = (boxes) => [...boxes].sort(compareBoxes);

// ── Blockers ────────────────────────────────────────────────────────────────
// A widget's blockers are the widgets that can push it down: in each column it covers, the nearest widget above it,
// plus any widget higher up that the nearest one overlaps (that widget can still grow past the nearest one's bottom).
//
// They are found in one sweep down the container. Each grid column keeps its last components:
// the lowest ones so far, which the next widget in that column sits under (more than one when they overlap).
// That makes the sweep O(widgets × columns) instead of comparing every pair.

// The grid columns a box covers, as [first, end). A saved left or width can be fractional (older apps stored them),
// so the span is widened to whole columns and clamped to the grid.
const columnSpan = (box) => {
  const left = box.left ?? 0;
  const first = Math.max(0, Math.floor(left));
  const end = Math.min(NO_OF_GRIDS, Math.ceil(left + (box.width ?? 0)));
  return [first, Math.max(first, end)];
};

// Whether two boxes really share horizontal space. Two boxes meeting at a fractional edge share a whole column without overlapping.
const overlapsHorizontally = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width;

// Looks in the widget's columns and collects the last component in each column it sits under. Those are its blockers.
const getBlockersForComponent = (lastComponents, box) => {
  const above = new Set(); // a wide widget is last in many columns, so each one is counted once.
  const [first, end] = columnSpan(box);

  for (let column = first; column < end; column++) {
    for (const last of lastComponents[column]) {
      if (overlapsHorizontally(last, box)) above.add(last);
    }
  }
  return [...above];
};

// Whether a widget sits completely under another one.
const isFullyBelow = (box, other) => box.top >= other.top + other.height && overlapsHorizontally(other, box);

// Makes a widget's `box` a last component in columns it spans through, replacing the ones it sits fully below.
// From there down, `box` is in front of them.
const addAsLastComponent = (lastComponents, box) => {
  const [first, end] = columnSpan(box);
  for (let column = first; column < end; column++) {
    lastComponents[column] = [...lastComponents[column].filter((other) => !isFullyBelow(box, other)), box];
  }
};

// Blockers of every box (Map of box id → blocker boxes). Depends only on saved layouts, so it can be kept until a layout is edited.
export const buildBlockers = (sortedBoxes) => {
  // initialize last components for each grid column
  const lastComponents = Array.from({ length: NO_OF_GRIDS }, () => []);
  const blockers = new Map();

  for (const box of sortedBoxes) {
    blockers.set(box.id, getBlockersForComponent(lastComponents, box));
    addAsLastComponent(lastComponents, box);
  }
  return blockers;
};

// The blockers a widget not in `sortedBoxes` would have if saved where it says: for a widget being dropped or dragged.
export const buildBlockersForComponent = (sortedBoxes, box) => {
  // initialize last components for each grid column
  const lastComponents = Array.from({ length: NO_OF_GRIDS }, () => []);

  // Walk the saved widgets top to bottom as buildBlockers does, and stop where `box` would sort: widgets below it
  // can't push it. The last components left are what `box` would sit under if it were saved there.
  for (const other of sortedBoxes) {
    if (compareBoxes(other, box) >= 0) break;
    addAsLastComponent(lastComponents, other);
  }

  return getBlockersForComponent(lastComponents, box);
};

// ── Rendered tops ───────────────────────────────────────────────────────────
// The rule, applied in saved order:
//
//   top(W) = W.top                                     when W has no blockers
//   top(W) = max over blockers B of (top(B) + flow(B)) + gap(W)
//   gap(W) = W.top − the lowest saved bottom of the blockers W sits below
//
// In words: W keeps one gap, the smallest the builder drew under its blockers,
// under whichever blocker now reaches lowest. Two widgets side by side ending
// at 100 and 80 with W at 110: W stays 10px under the one at 100, and when that
// one shrinks above 80, 10px under the other, not the 30px drawn under it.
// Taking the max (not adding the pushes up) keeps two side-by-side widgets that
// both grew from pushing W twice. A blocker W was drawn over (its saved bottom
// below W's top) keeps its own overlap with W: that overlap is no gap to keep
// under the others.
//
// flow(B) is B's current height: what it renders at, its saved height when it
// does not size to content, 0 when it is hidden and collapses. Nothing is
// remembered between passes, so the same heights always give the same layout.

// The bottom W's gap is measured from. Normally B's saved bottom. A widget the
// builder dropped onto a collapsible widget (above its saved bottom) was placed
// while that widget was drawn as a thin strip, so it keeps its offset from the
// widget's top instead and is pushed fully below it when the widget shows.
const gapBottom = (blocker, boxTop) => {
  const savedBottom = blocker.top + blocker.height;
  return blocker.collapsible && boxTop < savedBottom ? blocker.top : savedBottom;
};

// A collapsed widget gives up the gap under it as well as its height: what was
// below it moves up to where its top was, as if it had never been placed.
const collapsedAbove = (blocker, box, flow) =>
  blocker.collapsible && flow === 0 && box.top >= blocker.top + blocker.height;

// top = the lowest of (blocker's drawn top + its height now + the gap between both).
// The lowest, not the sum, so two side-by-side widgets that both grew push once.
// A box overlapping a blocker keeps the overlap but never rises above the blocker's top (D5).
export const topFromBlockers = (box, blockersOfBox, tops, flowOf) => {
  if (blockersOfBox.length === 0) return box.top;

  const bottomsAbove = blockersOfBox
    .map((blocker) => gapBottom(blocker, box.top))
    .filter((bottom) => bottom <= box.top);
  const gap = box.top - Math.max(...bottomsAbove);
  let top = -Infinity;
  for (const blocker of blockersOfBox) {
    const flow = flowOf(blocker.id);
    const blockerTop = tops.get(blocker.id);
    const bottom = gapBottom(blocker, box.top);
    let pushedTo = blockerTop + flow + (bottom > box.top ? box.top - bottom : gap);
    if (collapsedAbove(blocker, box, flow)) pushedTo = blockerTop;
    top = Math.max(top, blockerTop, pushedTo);
  }
  return top;
};

// Rendered top of every box (Map of box id → top in px).
// `sortedBoxes` in `compareBoxes` order, `blockers` from `buildBlockers`, `flowOf(id)` the current rendered height.
// Saved order guarantees each blocker is solved first.
export const solveTops = (sortedBoxes, blockers, flowOf) => {
  const tops = new Map();
  for (const box of sortedBoxes) {
    tops.set(box.id, topFromBlockers(box, blockers.get(box.id) ?? [], tops, flowOf));
  }
  return tops;
};

// The lowest rendered bottom, which is how tall the container's content is. A collapsed widget (flow 0) takes no room.
export const contentBottom = (boxes, tops, flowOf) => {
  let bottom = 0;
  for (const box of boxes) {
    const flow = flowOf(box.id);
    if (flow > 0) bottom = Math.max(bottom, tops.get(box.id) + flow);
  }
  return bottom;
};
