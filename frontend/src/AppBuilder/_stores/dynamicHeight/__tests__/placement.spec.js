import { savedTopFor } from '../placement';
import { buildBlockers, solveTops, sortBoxes } from '../solver';

// A widget's saved layout inside one container: `left`/`width` in columns (43 per row), `top`/`height` in px.
const box = (id, top, left, width, height, extra = {}) => ({ id, top, left, width, height, ...extra });

// The container as it is drawn: `boxes` saved, `heights` what the grown ones render at now.
const drawn = (boxes, heights = {}) => {
  const flowOf = (id) => heights[id] ?? boxes.find((b) => b.id === id).height;
  const sorted = sortBoxes(boxes);
  return { boxes, flowOf, tops: solveTops(sorted, buildBlockers(sorted), flowOf) };
};

// The widget being dropped: one column wide at column 0 unless given, 40 px high.
const dropped = (extra = {}) => ({ id: 'w', left: 0, width: 10, height: 40, ...extra });

describe('dynamic height: where a dropped widget is saved', () => {
  // t is saved at 0–40 and has grown to 0–90.
  const grownText = () => drawn([box('t', 0, 0, 20, 40)], { t: 90 });

  it('[DynamicHeight-PLACE-001] saves the drawn top as it is when nothing above it pushes', () => {
    const page = drawn([box('t', 0, 20, 20, 40)], { t: 90 }); // grown, but in other columns
    expect(savedTopFor({ ...page, box: dropped(), visibleTop: 120 })).toEqual({ savedTop: 120, renderedTop: 120 });
  });

  it('[DynamicHeight-PLACE-002] saves the top that draws where it was dropped, under a grown widget', () => {
    // Dropped 20 px under t's drawn bottom: saved 20 px under its saved bottom. `under`, further down the same column,
    // does not push it: only what is above where it lands does.
    const page = drawn([box('t', 0, 0, 20, 40), box('under', 100, 0, 20, 40)], { t: 90 });
    expect(savedTopFor({ ...page, box: dropped(), visibleTop: 110 })).toEqual({
      savedTop: 60,
      renderedTop: 110,
    });
  });

  it('[DynamicHeight-PLACE-003] goes by the larger push when it spans two grown widgets', () => {
    const page = drawn([box('a', 0, 0, 10, 40), box('b', 0, 10, 10, 40)], { a: 90, b: 120 });
    expect(savedTopFor({ ...page, box: dropped({ width: 20 }), visibleTop: 140 })).toEqual({
      savedTop: 60,
      renderedTop: 140,
    });
  });

  it('[DynamicHeight-PLACE-004] stays where it was dropped on the grown part of a widget, overlapping it', () => {
    // 30 px above t's drawn bottom: saved 30 px above its saved bottom (decision D5).
    expect(savedTopFor({ ...grownText(), box: dropped(), visibleTop: 60 })).toEqual({
      savedTop: 10,
      renderedTop: 60,
    });
  });

  it('[DynamicHeight-PLACE-005] lands at the first spot that works when dropped in a grown widget’s top band', () => {
    // Any saved top under t draws at least t's 50 px of growth below its top, so a drop at 20 lands at 50 (D5).
    expect(savedTopFor({ ...grownText(), box: dropped(), visibleTop: 20 })).toEqual({
      savedTop: 0,
      renderedTop: 50,
    });
  });

  it('[DynamicHeight-PLACE-009] counts a widget saved at the same spot as above it, being the newest positioned', () => {
    // a lands at t's own saved top and left. It is the most recently positioned, so it is drawn after t, under t's
    // growth (compareBoxes), even though its id comes first.
    const page = drawn([box('t', 0, 0, 20, 40, { updatedAt: '2026-01-01T00:00:00Z' })], { t: 90 });
    expect(savedTopFor({ ...page, box: dropped({ id: 'a' }), visibleTop: 20 })).toEqual({
      savedTop: 0,
      renderedTop: 50,
    });
  });

  it('[DynamicHeight-PLACE-006] leaves the dropped widget out of what pushes it, from where it was', () => {
    // w is moved down its own column: its old, grown self is not above it.
    const page = drawn([box('w', 0, 0, 10, 40), box('far', 0, 30, 10, 40)], { w: 90 });
    expect(savedTopFor({ ...page, box: dropped(), visibleTop: 20 })).toEqual({ savedTop: 20, renderedTop: 20 });
  });

  it('[DynamicHeight-PLACE-007] saves a lower top under a widget that draws shorter than it was saved', () => {
    // a is saved 100 high and draws 60: anything under it rises by 40.
    const page = drawn([box('a', 0, 0, 43, 100)], { a: 60 });
    expect(savedTopFor({ ...page, box: dropped(), visibleTop: 70 })).toEqual({ savedTop: 110, renderedTop: 70 });
  });

  it('[DynamicHeight-PLACE-008] saves a top on a grid row, the first one at or below the drop where the push is off the grid', () => {
    // An older app's t is saved 45 high and draws 90: a 45 px push. Saved 65 would draw at 110; 70 is the next row.
    const page = drawn([box('t', 0, 0, 20, 45)], { t: 90 });
    expect(savedTopFor({ ...page, box: dropped(), visibleTop: 110, step: 10 })).toEqual({
      savedTop: 70,
      renderedTop: 115,
    });
  });
});
