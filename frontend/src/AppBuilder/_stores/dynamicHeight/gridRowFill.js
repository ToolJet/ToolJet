import { GRID_HEIGHT } from '@/AppBuilder/AppCanvas/appCanvasConstants';

// ─────────────────────────────────────────────────────────────────────────────
// Whole grid rows (decision D9): a widget that sizes to its content takes the
// next whole grid row, as if it were resized by hand. Every top the engine
// places then lands on a grid line, so a drop next to a pushed widget lines up
// with it on the grid the editor draws.
//
// The engine rounds the heights it places (toGridRows). The widget is drawn at
// its content height, so the rest of its rounded box is drawn here, as bottom
// padding on the widget's own root: its background and border reach the
// bottom of the box. The height registry measures the box, so it takes this
// padding off again (drawnFill); a widget that shrinks is still seen to.
//
//   canvas box (.ele-<id>, height: auto)  ← measured: content + fill
//     .canvas-component
//       widget root                         ← padding-bottom: its own + fill
//
// A root drawn at a fixed height does not grow with its padding, so the box
// would never be resized: when no resize follows, the box is padded instead.
// A widget whose frame is an inner element (a Text Area's textarea) grows
// that frame to the next row itself, and needs no fill.
// ─────────────────────────────────────────────────────────────────────────────

/** The next whole grid row at or above `height`. */
export const roundUpToGridRow = (height) => Math.ceil(height / GRID_HEIGHT) * GRID_HEIGHT;

/** A height the content decides, in whole grid rows; a height the author set (`setHeight`) as it is. */
export const toGridRows = (height, setHeight) => (height === setHeight ? height : roundUpToGridRow(height));

// Heights at or below this are a widget that is not drawn (registry: NOT_DRAWN_MAX_HEIGHT).
const NOT_DRAWN_MAX_HEIGHT = 1;

const rootOf = (box) => box.querySelector('.canvas-component')?.firstElementChild ?? null;

/**
 * @param {object} options
 * @param {(callback: () => void) => void} options.requestFrame  runs a callback before the next paint
 */
export const createGridRowFill = ({ requestFrame }) => {
  // box → { target, original, base, value, extra }: where the fill is drawn (the root, or the box), the target's
  // own inline padding to give back, its padding in px to add to, the inline value written, and the fill in px.
  const fills = new WeakMap();
  const pending = new Map(); // box → content height, drawn on the next frame
  const awaitingResize = new Set(); // boxes whose root was just padded, until their resize is seen
  let frameRequested = false;

  const startFill = (target) => ({
    target,
    original: target.style.paddingBottom,
    base: parseFloat(getComputedStyle(target).paddingBottom) || 0,
    value: target.style.paddingBottom,
    extra: 0,
  });

  const draw = (fill, extra) => {
    const value = extra === 0 ? fill.original : `${fill.base + extra}px`;
    // No inline padding of its own: remove ours rather than writing '' (jsdom ignores an empty padding).
    if (value === '') fill.target.style.removeProperty('padding-bottom');
    else fill.target.style.paddingBottom = value;
    fill.extra = extra;
    fill.value = fill.target.style.paddingBottom; // as the browser writes it back
  };

  // Takes the fill off, unless the widget has drawn its own padding there since.
  const undraw = (fill) => {
    if (fill.target.isConnected && fill.target.style.paddingBottom === fill.value) draw(fill, 0);
  };

  /** The fill drawn in a box right now, in px: 0 once the widget redrew that padding or swapped its root. */
  const drawnFill = (box) => {
    const fill = fills.get(box);
    if (!fill || fill.extra === 0 || !fill.target.isConnected) return 0;
    if (fill.target !== box && rootOf(box) !== fill.target) return 0;
    return fill.target.style.paddingBottom === fill.value ? fill.extra : 0;
  };

  // A box padded on its root last frame and not resized since: its root keeps a fixed height. Pad the box.
  const padBoxesNotResized = () => {
    for (const box of awaitingResize) {
      const fill = fills.get(box);
      if (!fill || !box.isConnected) continue;
      const { extra } = fill;
      undraw(fill);
      const boxFill = startFill(box);
      fills.set(box, boxFill);
      draw(boxFill, extra);
    }
    awaitingResize.clear();
  };

  const drawPending = () => {
    frameRequested = false;
    if (awaitingResize.size > 0) padBoxesNotResized();
    for (const [box, contentHeight] of pending) {
      if (!box.isConnected) continue;
      const extra = contentHeight > NOT_DRAWN_MAX_HEIGHT ? roundUpToGridRow(contentHeight) - contentHeight : 0;
      const root = rootOf(box);
      let fill = fills.get(box);
      // A new root (the widget remounted it) starts over on the root.
      if (fill && fill.target !== box && fill.target !== root) {
        undraw(fill);
        fill = undefined;
      }
      // The widget drew its own padding over the fill: that is its padding now, and the fill goes on top of it.
      if (fill && fill.target.style.paddingBottom !== fill.value) fill = undefined;
      if (!fill) {
        fill = startFill(root ?? box);
        fills.set(box, fill);
      }
      if (drawnFill(box) === extra) continue;
      draw(fill, extra);
      if (fill.target !== box && extra > 0) awaitingResize.add(box);
    }
    pending.clear();
    if (awaitingResize.size > 0) requestFrameOnce();
  };

  const requestFrameOnce = () => {
    if (frameRequested) return;
    frameRequested = true;
    requestFrame(drawPending);
  };

  /** Draws the fill a box needs around `contentHeight` on the next frame; 0 or 1 (not drawn) takes it away. */
  const fillTo = (box, contentHeight) => {
    pending.set(box, contentHeight);
    requestFrameOnce();
  };

  /** The box was resized: a root padded last frame did grow it. */
  const resized = (box) => awaitingResize.delete(box);

  /** Takes the fill away from a box no longer watched. */
  const release = (box) => {
    pending.delete(box);
    awaitingResize.delete(box);
    const fill = fills.get(box);
    if (fill) undraw(fill);
    fills.delete(box);
  };

  return { fillTo, resized, release, drawnFill };
};
