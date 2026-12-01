import { GRID_HEIGHT } from '@/AppBuilder/AppCanvas/appCanvasConstants';

// ─────────────────────────────────────────────────────────────────────────────
// Dragging the bottom edge of a widget that grew with its content below that
// content sets its minimum height (decision D3): on release the box is still
// drawn at its content's height. To keep that from looking like the change was
// lost (D11), the box stays at its content's height while the edge is dragged,
// and a line with a handle shows the minimum being set, with stripes down to the
// content (what the content keeps drawn below it) and a "Min" label above it.
// At or past the content the minimum changes nothing, so nothing shows. Nothing
// jumps on release.
//
// The top edge mirrors it: the bottom edge stays where it is drawn, the box
// stays at its content's height (its top stops where the content needs it), and
// the line shows the minimum where the top edge is dragged to, with the stripes
// above it.
// ─────────────────────────────────────────────────────────────────────────────

const GUIDE_ATTRIBUTE = 'data-minimum-guide';

/**
 * How tall the edge being dragged makes the box: its height when the drag started plus how far the pointer has moved
 * since (down for the bottom edge, up for the top one). Not Moveable's own height, which is the box's current height
 * plus the last move: with the box held at its content, that would never go below the content, and would grow again as
 * soon as the pointer turned back.
 * @param {{ startHeight: number, startY: number, clientY: number, edge?: 'top' | 'bottom' }} drag
 */
export const draggedHeight = ({ startHeight, startY, clientY, edge = 'bottom' }) => {
  const moved = clientY - startY;
  return Math.max(GRID_HEIGHT, startHeight + (edge === 'top' ? -moved : moved));
};

/**
 * How tall the box is drawn while its bottom edge is dragged: never below the content it has grown to.
 * @param {{ dragged: number, grownTo: number | null }} sizes  where the edge is; the content's height, or null when the
 *   widget has not grown (its content's height is not known, so the box follows the edge)
 */
export const boxHeightWhileResizing = ({ dragged, grownTo }) =>
  grownTo == null ? dragged : Math.max(dragged, grownTo);

/**
 * Where the box's top is drawn while an edge is dragged: where it was for the bottom edge; for the top edge, where it
 * keeps the bottom edge in place, so a box held at its content stops there.
 * @param {{ edge: 'top' | 'bottom', top: number, startHeight: number, boxHeight: number }} sizes  the box's top and
 *   height when the drag started, and the height it is drawn at now
 */
export const boxTopWhileResizing = ({ edge, top, startHeight, boxHeight }) =>
  edge === 'top' ? top + startHeight - boxHeight : top;

/**
 * Shows the minimum being set, on a grid row as it will be saved, while it is shorter than the content; takes it away
 * otherwise.
 * @param {HTMLElement} box  the widget's canvas box (the ghost while resizing)
 * @param {{ minimum: number, content: number, edge?: 'top' | 'bottom' }} sizes  the height the edge is dragged to;
 *   the content's height; which edge
 */
export const showMinimumGuide = (box, { minimum, content, edge = 'bottom' }) => {
  const row = Math.round(minimum / GRID_HEIGHT) * GRID_HEIGHT;
  if (row >= content) {
    hideMinimumGuide(box);
    return;
  }
  let guide = box.querySelector(`[${GUIDE_ATTRIBUTE}]`);
  if (!guide) {
    // The line (the guide's top border) with its handle, the stripes (its background) and the label. Styled in Grid.css.
    guide = document.createElement('div');
    guide.setAttribute(GUIDE_ATTRIBUTE, '');
    guide.className = 'dynamic-height-minimum-guide';
    const knob = document.createElement('span');
    knob.dataset.part = 'knob';
    const label = document.createElement('span');
    label.dataset.part = 'label';
    guide.append(knob, label);
    box.appendChild(guide);
  }
  // The guide runs from the line to the content's far edge: down to its bottom for the bottom edge, up to its top for
  // the top edge.
  guide.dataset.edge = edge;
  guide.style.top = `${edge === 'top' ? 0 : row}px`;
  guide.style.height = `${content - row}px`;
  guide.lastChild.textContent = `Min ${row}`;
};

/** Takes the guide away (on release, or once the edge is at or past the content). */
export const hideMinimumGuide = (box) => {
  box?.querySelector(`[${GUIDE_ATTRIBUTE}]`)?.remove();
};
