import { GRID_HEIGHT } from '@/AppBuilder/AppCanvas/appCanvasConstants';

// ─────────────────────────────────────────────────────────────────────────────
// Dragging the bottom edge of a widget that grew with its content below that
// content sets its minimum height (decision D3): on release the box is still
// drawn at its content's height. To keep that from looking like the change was
// lost (D11), the box stays at its content's height while the edge is dragged,
// and a dashed line with a label shows the minimum being set. Nothing jumps on
// release.
// ─────────────────────────────────────────────────────────────────────────────

const GUIDE_ATTRIBUTE = 'data-minimum-guide';

/**
 * Where the bottom edge is dragged to: the box's height when the drag started plus how far the pointer has moved since.
 * Not Moveable's own height, which is the box's current height plus the last move: with the box held at its content,
 * that would never go below the content, and would grow again as soon as the pointer turned back.
 * @param {{ startHeight: number, startY: number, clientY: number }} drag
 */
export const draggedHeight = ({ startHeight, startY, clientY }) =>
  Math.max(GRID_HEIGHT, startHeight + clientY - startY);

/**
 * How tall the box is drawn while its bottom edge is dragged: never below the content it has grown to.
 * @param {{ dragged: number, grownTo: number | null }} sizes  where the edge is; the content's height, or null when the
 *   widget has not grown (its content's height is not known, so the box follows the edge)
 */
export const boxHeightWhileResizing = ({ dragged, grownTo }) =>
  grownTo == null ? dragged : Math.max(dragged, grownTo);

/**
 * Shows the minimum being set inside the box, on a grid row as it will be saved; takes it away once the edge is back
 * at or below the content.
 * @param {HTMLElement} box  the widget's canvas box
 * @param {{ minimum: number, content: number }} sizes  where the edge is dragged to; the content's height
 */
export const showMinimumGuide = (box, { minimum, content }) => {
  const row = Math.round(minimum / GRID_HEIGHT) * GRID_HEIGHT;
  if (row >= content) {
    hideMinimumGuide(box);
    return;
  }
  let guide = box.querySelector(`[${GUIDE_ATTRIBUTE}]`);
  if (!guide) {
    // The dashed line, with its label as a chip sitting on it.
    guide = document.createElement('div');
    guide.setAttribute(GUIDE_ATTRIBUTE, '');
    guide.className = 'dynamic-height-minimum-guide';
    guide.appendChild(document.createElement('span'));
    box.appendChild(guide);
  }
  guide.style.top = `${row}px`;
  guide.firstChild.textContent = `Min ${row}px · content ${content}px`;
};

/** Takes the guide away (on release). */
export const hideMinimumGuide = (box) => {
  box?.querySelector(`[${GUIDE_ATTRIBUTE}]`)?.remove();
};
