// Widgets a drop moves slide into place instead of jumping (decision D10): a container with Dynamic height grows or
// shrinks when a widget is dropped into it or taken out, and the widgets under it move. While the canvas has this
// class its widgets' moves are transitions (Grid.css). A class on one element rather than state: nothing re-renders.
export const SETTLING_CLASS = 'dynamic-height-settling';

// The pass after a drop runs on the next frame, and its slide takes 150 ms (Grid.css).
const SETTLE_MS = 300;

const timers = new WeakMap(); // canvas → its pending settle

/**
 * @param {HTMLElement | null} canvas  the page's canvas
 * @param {() => void} onSettled  runs once the widgets are in place (outlines measured mid-slide are stale)
 */
export const settleAfterDrop = (canvas, onSettled) => {
  if (!canvas) return;
  clearTimeout(timers.get(canvas));
  canvas.classList.add(SETTLING_CLASS);
  timers.set(
    canvas,
    setTimeout(() => {
      timers.delete(canvas);
      canvas.classList.remove(SETTLING_CLASS);
      onSettled?.();
    }, SETTLE_MS)
  );
};

/**
 * Stops the slide at once: a widget dragged or resized while the canvas still slides would trail the pointer.
 * @param {HTMLElement | null} canvas  the page's canvas
 */
export const cancelSettle = (canvas) => {
  if (!canvas) return;
  clearTimeout(timers.get(canvas));
  timers.delete(canvas);
  canvas.classList.remove(SETTLING_CLASS);
};
