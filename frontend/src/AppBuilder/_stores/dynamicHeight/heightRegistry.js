import { createGridRowFill } from './gridRowFill';

// ─────────────────────────────────────────────────────────────────────────────
// Height registry: one ResizeObserver for every widget that sizes to its
// content.
//
// The browser reports sizes it has already laid out, so measuring here never
// forces a layout (no offsetHeight reads in a loop). Each report is mapped
// back to its widget, rounded to whole pixels, and dropped when nothing
// changed; whatever is left goes to `report` in one batch per browser frame.
//
// A widget is described by the caller, e.g. { key, id, contextIndices,
// moduleId, layout }. Only `key` (its layout key, see layoutKeys.js) is read
// here; the rest is handed back untouched with each height.
//
// A widget's box is filled down to the next grid row (gridRowFill.js).
// That fill is taken off what is measured, so the reported height is always the content's.
// ─────────────────────────────────────────────────────────────────────────────

// Heights at or below this are not real sizes: 0 is a widget that is not drawn
// (a hidden tab, a closed modal, a collapsed accordion) and 1 is the editor's
// strip for a hidden widget (a 0 px box with a 1 px border). The widget keeps
// its last height and reports again once it is drawn.
const NOT_DRAWN_MAX_HEIGHT = 1;

const borderBoxHeight = (entry) => entry.borderBoxSize?.[0]?.blockSize ?? entry.target.offsetHeight;

/**
 * @param {object} options
 * @param {(changes: Array<object>) => void} options.report  receives the widgets whose height changed, each with `height`
 * @param {typeof ResizeObserver} [options.ResizeObserver]  the browser's by default; injectable for tests
 * @param {(callback: () => void) => void} [options.requestFrame]  runs a callback before the next paint; the
 *   browser's requestAnimationFrame by default, injectable for tests
 */
export const createHeightRegistry = (options) => {
  const { report, ResizeObserver, requestFrame } = options;

  let observer = null; // made when the first widget is watched, dropped when the last one is unwatched

  const widgets = new Map(); // element → widget
  const frozenKeys = new Set(); // widget keys whose reports are ignored for now
  const floors = new Map(); // held widget key → the height it may not shrink below
  const heldReports = new Map(); // held widget key → its latest report below its floor, dropped for now
  const awaited = new Set(); // elements observed but not reported on yet

  // The browser reports only changes, so this is where a widget's height is still known after the rendered layouts were cleared.
  const lastReports = new Map(); // Widget key → its last report ({ ...widget, height })

  // A widget sized to its content rarely ends on a grid line.
  // The fill adds bottom padding to the widget so it reaches the next grid row, and remembers how much it added (gridRowFill.js).
  const fill = createGridRowFill({
    requestFrame: requestFrame ?? ((callback) => globalThis.requestAnimationFrame?.(callback)),
  });

  const handleResize = (entries) => {
    const changes = [];
    for (const entry of entries) {
      const widget = widgets.get(entry.target);
      if (!widget) continue;
      awaited.delete(entry.target); // any report counts as measured, even one dropped below

      // Tells the fill this widget box did resize, so the padding it added worked and it need not pad the box instead.
      fill.resized(entry.target);

      // The widget box includes the padding the fill added. Take that off to get the content's own height.
      const height = Math.round(borderBoxHeight(entry)) - fill.drawnFill(entry.target);

      // A frozen widget (being dragged or resized) keeps its padding as it is.
      if (frozenKeys.has(widget.key)) continue;

      // Pads the box up to the next grid row, on the next frame.
      // Called before the checks below because a hidden widget must lose its padding, and one whose padding was overwritten must get it back, with no new height.
      fill.fillTo(entry.target, height);

      if (height <= NOT_DRAWN_MAX_HEIGHT) continue;
      const change = { ...widget, height };
      if (floors.has(widget.key)) {
        if (height < floors.get(widget.key)) {
          heldReports.set(widget.key, change);
          continue;
        }
        heldReports.delete(widget.key);
      }
      if (lastReports.get(widget.key)?.height === height) continue;

      lastReports.set(widget.key, change);
      changes.push(change);
    }
    if (changes.length > 0) report(changes);
  };

  const observe = (element, widget) => {
    // Read now, not when the registry is made: the store makes it before a test or polyfill may define one.
    const Observer = ResizeObserver ?? globalThis.ResizeObserver;
    if (!Observer || !element) return;
    observer ??= new Observer(handleResize);

    widgets.set(element, widget);
    awaited.add(element);

    // The border box is what the widget takes on the canvas, padding and border included.
    observer.observe(element, { box: 'border-box' });
  };

  const unobserve = (element) => {
    const widget = widgets.get(element);
    if (!widget) return;

    lastReports.delete(widget.key); // so a remount reports its first height even if it matches
    heldReports.delete(widget.key);
    awaited.delete(element);
    widgets.delete(element);
    fill.release(element); // takes off the padding the fill added
    observer.unobserve(element);

    if (widgets.size === 0) {
      observer.disconnect();
      observer = null;
    }
  };

  // A frozen widget (one being dragged or resized in the editor) keeps its last
  // height: its reports are ignored until it is unfrozen.
  const setFrozen = (key, frozen) => {
    if (frozen) frozenKeys.add(key);
    else frozenKeys.delete(key);
  };

  // A held widget (one showing a loading state, say) does not shrink below
  // `floorHeight`, where it is placed: smaller reports are dropped until it is
  // released, when the latest one is reported if it is still news (the browser
  // reports only changes, so it would not come again). It may still grow.
  const hold = (key, floorHeight) => floors.set(key, floorHeight);

  const release = (key) => {
    floors.delete(key);
    const change = heldReports.get(key);
    heldReports.delete(key);
    if (!change || lastReports.get(key)?.height === change.height) return;
    lastReports.set(key, change);
    report([change]);
  };

  // Whether a watched widget has not reported its first size yet.
  // The scheduler waits a few frames for these, so a container that just mounted
  // is sized once from real heights rather than from defaults and again a frame later.
  const isAwaitingMeasurement = () => awaited.size > 0;

  // Gives up on widgets that never got a size (an element that stays detached),
  // so one lost widget cannot delay every later pass.
  const forgetAwaitedMeasurements = () => awaited.clear();

  // The last report of every watched widget, each with its height.
  // The scheduler places a whole module from these, since the browser won't report a height that hasn't changed.
  const measuredHeights = () => lastReports.values();

  // The last height a widget reported, or undefined if it hasn't reported one.
  // The scheduler falls back to it when a widget is placed again without a new height.
  const measuredHeight = (key) => lastReports.get(key)?.height;

  return {
    observe,
    unobserve,
    setFrozen,
    hold,
    release,
    isAwaitingMeasurement,
    forgetAwaitedMeasurements,
    measuredHeights,
    measuredHeight,
  };
};
