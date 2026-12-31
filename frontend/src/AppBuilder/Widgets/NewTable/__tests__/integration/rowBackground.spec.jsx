/**
 * Row background (styles.rowBackgroundColor): a colour for whole data rows, static or worked out per row from rowData.
 * Which colour wins against selected, hover and striped rows is CSS, checked in a real browser (Table-ROWBG-007).
 * Pinned cells (Table-ROWBG-005) are unit-tested in _utils/__tests__/rowBackground.spec.js: jsdom drops their var() value.
 */
import { screen, waitFor } from '@testing-library/react';
import { createWidgetHarness, binding, drain, store } from '../../../__tests__/integration/widgetHarness';
import { componentTypeDefinitionMap } from '@/AppBuilder/WidgetManager/componentTypes';

const ID = 't1';
const ROWS = [
  { id: 1, name: 'a', status: 'overdue' },
  { id: 2, name: 'b', status: 'ok' },
  { id: 3, name: 'c', status: 'overdue' },
];
const nameColumn = (extra = {}) => ({ id: 'c1', name: 'name', key: 'name', columnType: 'string', ...extra });
const statusColumn = (extra = {}) => ({ id: 'c2', name: 'status', key: 'status', columnType: 'string', ...extra });

const HARNESS = {
  componentType: 'Table',
  handle: 'table1',
  id: ID,
  widgetHeight: 460,
  widgetWidth: 750,
  // the row virtualizer renders only rows that fit the measured body height, which jsdom reports as 0
  offsetHeight: 460,
  defaultProperties: {
    data: binding(`{{${JSON.stringify(ROWS)}}}`),
    columns: { value: [nameColumn(), statusColumn()] },
  },
};
const widget = createWidgetHarness(HARNESS);

beforeEach(widget.setup);
afterEach(widget.teardown);

const renderTable = async (harness, { properties, styles } = {}) => {
  harness.render({ currentMode: 'view', properties, styles });
  await screen.findByRole('columnheader', { name: /name/i });
};

const rows = () => [...document.querySelectorAll('tbody tr.table-row[data-index]')];
const cellsOf = (row) => [...row.querySelectorAll('td')];
const rowBackgrounds = () => rows().map((row) => row.style.backgroundColor);
const cellOf = (column, index) => document.querySelector(`[data-cy="table1-${column}-row-${index}"]`);

describe('Table-ROWBG no row background', () => {
  test('[Table-ROWBG-001] a Table saved before the setting existed looks as it does today', async () => {
    const savedBefore = createWidgetHarness({
      ...HARNESS,
      seedFromRegisteredDefinition: false,
      defaultStyles: componentTypeDefinitionMap.Table.definition.styles,
      defaultProperties: { ...componentTypeDefinitionMap.Table.definition.properties, ...HARNESS.defaultProperties },
    });
    await savedBefore.setup();
    try {
      await renderTable(savedBefore);

      expect(rows()).toHaveLength(3);
      expect(rowBackgrounds()).toEqual(['', '', '']);
      rows().forEach((row) => cellsOf(row).forEach((cell) => expect(cell.style.backgroundColor).toBe('inherit')));
    } finally {
      savedBefore.teardown();
    }
  });

  test('[Table-ROWBG-001] an empty row background leaves every row uncoloured', async () => {
    await renderTable(widget, { styles: { rowBackgroundColor: { value: '' } } });

    expect(rowBackgrounds()).toEqual(['', '', '']);
  });
});

describe('Table-ROWBG static colour', () => {
  test('[Table-ROWBG-002] a plain colour colours every data row, and cells without a column colour show it', async () => {
    await renderTable(widget, { styles: { rowBackgroundColor: { value: '#fde2e2' } } });

    expect(rowBackgrounds()).toEqual(['rgb(253, 226, 226)', 'rgb(253, 226, 226)', 'rgb(253, 226, 226)']);
    rows().forEach((row) => cellsOf(row).forEach((cell) => expect(cell.style.backgroundColor).toBe('inherit')));
  });

  test('[Table-ROWBG-002] the empty-state row of a Table without data is not coloured', async () => {
    widget.render({
      currentMode: 'view',
      properties: { data: binding('{{[]}}') },
      styles: { rowBackgroundColor: { value: '#fde2e2' } },
    });
    await screen.findByRole('columnheader', { name: /name/i });

    expect(rows()).toHaveLength(0);
    document.querySelectorAll('tbody tr').forEach((row) => expect(row.style.backgroundColor).toBe(''));
  });
});

describe('Table-ROWBG per-row expression', () => {
  test('[Table-ROWBG-003] a rowData expression colours only the rows it resolves a colour for', async () => {
    await renderTable(widget, {
      styles: { rowBackgroundColor: { value: "{{rowData.status === 'overdue' ? '#fde2e2' : ''}}" } },
    });

    expect(rowBackgrounds()).toEqual(['rgb(253, 226, 226)', '', 'rgb(253, 226, 226)']);
  });

  test('[Table-ROWBG-003] an expression that fails for a row leaves that row uncoloured', async () => {
    await renderTable(widget, {
      styles: { rowBackgroundColor: { value: "{{rowData.status === 'ok' ? rowData.missing.colour : '#fde2e2'}}" } },
    });

    expect(rowBackgrounds()).toEqual(['rgb(253, 226, 226)', '', 'rgb(253, 226, 226)']);
  });
});

describe('Table-ROWBG column cell colour', () => {
  test('[Table-ROWBG-004] a column cell colour wins on its cells, the other cells show the row colour', async () => {
    await renderTable(widget, {
      properties: { columns: { value: [nameColumn({ cellBackgroundColor: '#d1fae5' }), statusColumn()] } },
      styles: { rowBackgroundColor: { value: '#fde2e2' } },
    });

    const nameCell = cellOf('name', 0);
    const statusCell = cellOf('status', 0);
    expect(rows()[0].style.backgroundColor).toBe('rgb(253, 226, 226)');
    expect(nameCell.style.backgroundColor).toBe('rgb(209, 250, 229)');
    expect(statusCell.style.backgroundColor).toBe('inherit');
  });
});

describe('Table-ROWBG changes', () => {
  test('[Table-ROWBG-006] rows re-colour when the data and then the expression change', async () => {
    await renderTable(widget, {
      styles: { rowBackgroundColor: { value: "{{rowData.status === 'overdue' ? '#fde2e2' : ''}}" } },
    });
    expect(rowBackgrounds()).toEqual(['rgb(253, 226, 226)', '', 'rgb(253, 226, 226)']);

    const allOverdue = ROWS.map((row) => ({ ...row, status: 'overdue' }));
    await widget.session.store.act(() => {
      widget.setComponentProperty(ID, 'data', `{{${JSON.stringify(allOverdue)}}}`, 'properties');
    });
    await waitFor(() =>
      expect(rowBackgrounds()).toEqual(['rgb(253, 226, 226)', 'rgb(253, 226, 226)', 'rgb(253, 226, 226)'])
    );

    await widget.session.store.act(() => {
      widget.setComponentProperty(ID, 'rowBackgroundColor', "{{rowData.id === 2 ? '#d1fae5' : ''}}", 'styles');
    });
    await waitFor(() => expect(rowBackgrounds()).toEqual(['', 'rgb(209, 250, 229)', '']));
  });

  test('[Table-ROWBG-006] rows re-colour when a variable the expression reads changes', async () => {
    await renderTable(widget, {
      styles: { rowBackgroundColor: { value: "{{rowData.status === variables.hot ? '#fde2e2' : ''}}" } },
    });
    expect(rowBackgrounds()).toEqual(['', '', '']);

    await widget.session.store.act(async () => {
      store().setVariable('hot', 'ok');
      await drain();
    });
    await waitFor(() => expect(rowBackgrounds()).toEqual(['', 'rgb(253, 226, 226)', '']));
  });
});
