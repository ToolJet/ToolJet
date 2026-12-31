// The background a data cell gets from its column colour, its pinning and its row's Row background. jsdom drops
// var() values, so the pinned-cell result is checked here rather than on the rendered cell.
import { getCellBackgroundColor, PINNED_CELL_BACKGROUND, toRowBackground } from '../rowBackground';

const ROW = '#fde2e2';

describe('Table-ROWBG pinned cells', () => {
  test('[Table-ROWBG-005] a pinned cell without a column colour takes the row colour of a coloured row', () => {
    // inherit reads the row's own background, so a selected or hovered row still repaints the pinned cell
    for (const cellColor of [undefined, null, '', 'inherit', 'transparent']) {
      expect(getCellBackgroundColor({ cellColor, pinned: 'left', rowBackground: ROW })).toBe('inherit');
    }
  });

  test('[Table-ROWBG-005] a pinned cell of an uncoloured row keeps the pinned background', () => {
    expect(getCellBackgroundColor({ cellColor: '', pinned: 'right', rowBackground: undefined })).toBe(
      PINNED_CELL_BACKGROUND
    );
  });

  test('[Table-ROWBG-005] a pinned cell with a column colour keeps it in a coloured row', () => {
    expect(getCellBackgroundColor({ cellColor: '#d1fae5', pinned: 'left', rowBackground: ROW })).toBe('#d1fae5');
  });
});

describe('Table-ROWBG resolved row colour', () => {
  test('[Table-ROWBG-003] an empty, blank or non-text result means no row colour', () => {
    for (const resolved of [undefined, null, '', '   ', 0, false, {}]) {
      expect(toRowBackground(resolved)).toBeUndefined();
    }
    expect(toRowBackground(' #fde2e2 ')).toBe('#fde2e2');
  });
});
