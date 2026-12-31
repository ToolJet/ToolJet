export const PINNED_CELL_BACKGROUND = 'var(--cc-table-pinned-column-bg, var(--cc-surface1-surface))';

const NO_CELL_COLOR = [undefined, null, '', 'inherit', 'transparent'];

// A row's resolved Row background: a non-blank string, or undefined for no colour.
export const toRowBackground = (resolved) =>
  typeof resolved === 'string' && resolved.trim() ? resolved.trim() : undefined;

// A column colour always wins. A pinned cell without one must stay opaque: in a coloured row it inherits the row's
// background, so selected and hover colours still reach it; otherwise it takes the pinned background.
export const getCellBackgroundColor = ({ cellColor, pinned, rowBackground }) => {
  if (pinned && NO_CELL_COLOR.includes(cellColor)) return rowBackground ? 'inherit' : PINNED_CELL_BACKGROUND;
  return cellColor ?? 'inherit';
};
