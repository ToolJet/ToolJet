export const tableConfig = {
  name: 'Table',
  displayName: 'Table',
  description: 'Display paginated tabular data',
  component: 'Table',
  properties: {
    title: {
      type: 'string',
      displayName: 'Title',
      validation: {
        schema: { type: 'string' },
      },
    },
    dataSourceSelector: {
      type: 'dropdownMenu',
      displayName: 'Data source',
      options: [{ name: 'Raw JSON', value: 'rawJson' }],
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'array' }, { type: 'object' }] } },
      newLine: true,
    },
    data: {
      type: 'code',
      displayName: ' ',
      validation: {
        schema: {
          type: 'array',
          element: { type: 'object' },
        },
        defaultValue: "[{ id: 1, name: 'Sarah', email: 'sarah@mail.com' }]",
      },
      conditionallyRender: {
        key: 'dataSourceSelector',
        value: 'rawJson',
      },
    },
    loadingState: {
      type: 'toggle',
      displayName: 'Loading state',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    columns: {
      type: 'array',
      displayName: 'Table Columns',
    },
    useDynamicColumn: {
      type: 'toggle',
      displayName: 'Use dynamic column',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    autogenerateColumns: {
      type: 'toggle',
      displayName: 'Lock column schema',
      isFxNotRequired: true,
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    columnData: {
      type: 'code',
      displayName: 'Column data',
      validation: {
        schema: { type: 'array', element: { type: 'object' } },
        defaultValue:
          "{{[{name: 'email', key: 'email', id: '1'}, {name: 'Full name', key: 'name', id: '2', isEditable: true}]}}}",
      },
    },
    rowsPerPage: {
      type: 'code',
      displayName: 'Number of rows per page',
      validation: {
        schema: { type: 'number', size: { min: 1 }, defaultValue: 10 },
        defaultValue: 10,
      },
    },

    enableNextButton: {
      type: 'toggle',
      displayName: 'Enable next page button',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    enabledSort: {
      type: 'toggle',
      displayName: 'Enable column sorting',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    hideColumnSelectorButton: {
      type: 'toggle',
      displayName: 'Hide column selector button',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    enablePrevButton: {
      type: 'toggle',
      displayName: 'Enable previous page button',
      validation: {
        schema: { type: 'boolean' },
      },
    },
    totalRecords: {
      type: 'code',
      displayName: 'Total records server side',
      validation: {
        schema: { type: 'number' },
        defaultValue: 10,
      },
    },
    serverSideRowsPerPage: {
      type: 'code',
      displayName: 'Number of rows per page',
    },
    enablePagination: {
      type: 'toggle',
      displayName: 'Enable pagination',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    serverSidePagination: {
      type: 'clientServerSwitch',
      displayName: 'Type',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
      options: [
        { displayName: 'Client side', value: 'clientSide' },
        { displayName: 'Server side', value: 'serverSide' },
      ],
    },
    serverSideSearch: {
      type: 'clientServerSwitch',
      displayName: 'Type',
      options: [
        { displayName: 'Client side', value: 'clientSide' },
        { displayName: 'Server side', value: 'serverSide' },
      ],
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    serverSideSort: {
      type: 'clientServerSwitch',
      displayName: 'Type',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
      options: [
        { displayName: 'Client side', value: 'clientSide' },
        { displayName: 'Server side', value: 'serverSide' },
      ],
    },
    defaultSortColumn: {
      type: 'select',
      displayName: 'Default sort column',
      options: [],
      newLine: true,
      fullWidth: true,
      validation: {
        schema: { type: 'string' },
        defaultValue: '',
      },
    },
    defaultSortDirection: {
      type: 'switch',
      displayName: 'Sort order',
      isIcon: true,
      options: [
        { displayName: 'Ascending', value: 'asc', lucideIconName: 'sort-asc' },
        { displayName: 'Descending', value: 'desc', lucideIconName: 'sort-desc' },
        { displayName: 'Auto', value: 'auto', lucideIconName: 'refresh-ccw' },
      ],
      validation: {
        schema: { type: 'string' },
        defaultValue: 'auto',
      },
    },
    serverSideFilter: {
      type: 'clientServerSwitch',
      displayName: 'Type',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
      options: [
        { displayName: 'Client side', value: 'clientSide' },
        { displayName: 'Server side', value: 'serverSide' },
      ],
      defaultValue: 'clientSide',
    },
    actionButtonBackgroundColor: {
      type: 'colorSwatches',
      displayName: 'Background color',
      validation: {
        schema: { type: 'string' },
        defaultValue: '#375FCF',
      },
    },
    actionButtonTextColor: {
      type: 'colorSwatches',
      displayName: 'Text color',
      validation: {
        schema: { type: 'string' },
        defaultValue: '#fff',
      },
    },
    displaySearchBox: {
      type: 'toggle',
      displayName: 'Show search',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    showDownloadButton: {
      type: 'toggle',
      displayName: 'Show download button',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    showFilterButton: {
      type: 'toggle',
      displayName: 'Enable filtering',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    showBulkUpdateActions: {
      type: 'toggle',
      displayName: 'Show update buttons',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    disableSaveChanges: {
      type: 'toggle',
      displayName: 'Disable save changes button',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    disableAddNewRowSave: {
      type: 'toggle',
      displayName: 'Disable add new row save button',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    allowSelection: {
      type: 'toggle',
      displayName: 'Allow selection',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    showBulkSelector: {
      type: 'toggle',
      displayName: 'Bulk selection',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    highlightSelectedRow: {
      type: 'toggle',
      displayName: 'Highlight selected row',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    disableRowDeselection: {
      type: 'toggle',
      displayName: 'Disable row deselection',
      tip: 'Prevents deselecting a row by clicking its cells. Does not affect the selection checkbox.',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    defaultSelectedRow: {
      type: 'code',
      displayName: 'Default selected row',
      validation: {
        schema: {
          type: 'object',
        },
        defaultValue: { id: 1 },
      },
    },

    showAddNewRowButton: {
      type: 'toggle',
      displayName: 'Show add new row button',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    addNewRowIn: {
      type: 'switch',
      displayName: 'Add new row in',
      validation: { schema: { type: 'string' }, defaultValue: 'dialog' },
      options: [
        { displayName: 'Table', value: 'table' },
        { displayName: 'Dialog', value: 'dialog' },
      ],
    },
    allowAddingMultipleRows: {
      type: 'toggle',
      displayName: 'Allow adding multiple rows',
      // no defaultValue: apps saved before this property existed must keep multi-row adding on
      validation: { schema: { type: 'boolean' } },
    },
    addNewRowColumns: {
      type: 'code',
      displayName: 'Columns to include',
      validation: { schema: { type: 'array', element: { type: 'string' } } },
    },
    showRefreshButton: {
      type: 'toggle',
      displayName: 'Show refresh button',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    selectRowOnCellEdit: {
      type: 'toggle',
      displayName: 'Select row on cell edit',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    visibility: {
      type: 'toggle',
      displayName: 'Visibility',
      validation: {
        schema: { type: 'boolean' },
      },
    },

    collapseWhenHidden: {
      type: 'toggle',
      displayName: 'Collapse when hidden',
      validation: { schema: { type: 'boolean' }, defaultValue: false },
      section: 'additionalActions',
    },
    disabledState: {
      type: 'toggle',
      displayName: 'Disable',
      validation: {
        schema: { type: 'boolean' },
      },
    },
    dynamicHeight: {
      type: 'toggle',
      displayName: 'Dynamic height',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
      section: 'additionalActions',
    },
    enableExpandableRows: {
      type: 'toggle',
      displayName: 'Enable expandable rows',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    expansionHeight: {
      type: 'number',
      displayName: 'Expanded row height',
      validation: {
        schema: { type: 'number' },
        defaultValue: 229,
      },
      conditionallyRender: {
        key: 'enableExpandableRows',
        value: true,
      },
    },
  },
  others: {
    showOnDesktop: { type: 'toggle', displayName: 'Show on desktop ' },
    showOnMobile: { type: 'toggle', displayName: 'Show on mobile' },
  },
  defaultSize: {
    width: 25,
    height: 460,
  },
  events: {
    onRowHovered: { displayName: 'Row hovered' },
    onRowClicked: { displayName: 'Row clicked' },
    onRowSelectionChanged: { displayName: 'Row selection changed' },
    onExpand: { displayName: 'Row expanded' },
    onBulkUpdate: { displayName: 'Save changes' },
    onPageChanged: { displayName: 'Page changed' },
    onNextPageClicked: { displayName: 'Next page' },
    onPreviousPageClicked: { displayName: 'Previous page' },
    onSearch: { displayName: 'Search' },
    onCancelChanges: { displayName: 'Cancel changes' },
    onSort: { displayName: 'Sort applied' },
    onCellValueChanged: { displayName: 'Cell value changed' },
    onFilterChanged: { displayName: 'Filter changed' },
    onNewRowsAdded: { displayName: 'Add new rows' },
    onAddNewRowCancelled: { displayName: 'Add new row cancelled' },
    onTableDataDownload: { displayName: 'Download data' },
    onRefresh: { displayName: 'Refresh' },
    onHeaderClick: { displayName: 'Header clicked' },
  },
  styles: {
    // Look: the shadcn/ui skin (NewTable/shadcnLook.scss) restyles the same table (frame, toolbar, header, rows,
    // buttons, pagination); every property, column type, event and action works the same in both looks.
    tableLook: {
      type: 'select',
      displayName: 'Look',
      options: [
        { name: 'ToolJet UI 1.0', value: 'default' },
        { name: 'ToolJet UI 2.0', value: 'shadcn' },
      ],
      validation: {
        schema: { type: 'string' },
        defaultValue: 'default',
      },
      accordian: 'Container',
    },
    columnTitleColor: {
      type: 'colorSwatches',
      displayName: 'Column title',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-placeholder-text)' },
      accordian: 'Column Header',
    },
    columnHeaderWrap: {
      type: 'switch',
      displayName: 'Overflow',
      validation: { schema: { type: 'string' } },
      accordian: 'Column Header',
      options: [
        { displayName: 'None', value: 'fixed' },
        { displayName: 'Wrap', value: 'wrap' },
      ],
    },
    headerCasing: {
      type: 'switch',
      displayName: 'Header casing',
      validation: { schema: { type: 'string' } },
      accordian: 'Column Header',
      options: [
        { displayName: 'As typed', value: 'none' },
        { displayName: 'AA', value: 'uppercase' },
      ],
    },
    columnBackgroundColor: {
      type: 'colorSwatches',
      displayName: 'Background',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-surface2-surface)' },
      accordian: 'Column Header',
    },
    textColor: {
      type: 'colorSwatches',
      displayName: 'Text',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-primary-text)',
      },
      accordian: 'Data',
    },
    selectedRowColor: {
      type: 'colorSwatches',
      displayName: 'Selected row',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-surface2-surface)',
      },
      accordian: 'Data',
    },
    tableType: {
      type: 'select',
      displayName: 'Row style',
      options: [
        { name: 'Regular', value: 'table-classic' },
        { name: 'Bordered', value: 'table-bordered' },
        { name: 'Striped', value: 'table-striped' },
      ],
      validation: {
        schema: { type: 'string' },
        defaultValue: 'table-classic',
      },
      accordian: 'Data',
    },
    cellSize: {
      type: 'select',
      displayName: 'Cell height',
      options: [
        { name: 'Regular', value: 'regular' },
        { name: 'Condensed', value: 'condensed' },
      ],
      validation: {
        schema: { type: 'string' },
        defaultValue: 'regular',
      },
      accordian: 'Data',
    },
    contentWrap: {
      type: 'toggle',
      showLabel: false,
      toggleLabel: 'Content wrap',
      validation: {
        schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'boolean' }] },
      },
      accordian: 'Data',
    },
    maxRowHeight: {
      type: 'switch',
      displayName: 'Max row height',
      validation: { schema: { type: 'string' } },
      accordian: 'Data',
      options: [
        { displayName: 'Auto', value: 'auto' },
        { displayName: 'Custom', value: 'custom' },
      ],
      conditionallyRender: {
        key: 'contentWrap',
        value: true,
      },
    },
    maxRowHeightValue: {
      type: 'tableRowHeightInput',
      isFxNotRequired: true,
      showLabel: false,
      validation: {
        schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] },
      },
      accordian: 'Data',
      conditionallyRender: [
        {
          key: 'maxRowHeight',
          value: 'custom',
        },
        {
          key: 'contentWrap',
          value: true,
        },
      ],
    },
    actionButtonRadius: {
      type: 'numberInput',
      displayName: 'Action button radius',
      validation: {
        schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'boolean' }] },
      },
      accordian: 'Data',
      section: 'deprecated',
      tip: 'Action buttons are deprecated and will be removed in a future update. Use the new Button column instead by adding a new column and selecting type as a button.',
    },
    containerBackgroundColor: {
      type: 'colorSwatches',
      displayName: 'Background',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-surface1-surface)' },
      accordian: 'Container',
    },
    rowBackgroundColor: {
      type: 'colorSwatches',
      displayName: 'Row background',
      placeholder: 'Default',
      validation: { schema: { type: 'string' } },
      accordian: 'Container',
    },
    borderRadius: {
      type: 'numberInput',
      displayName: 'Border radius',
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] } },
      accordian: 'Container',
    },
    borderColor: {
      type: 'colorSwatches',
      displayName: 'Border',
      validation: {
        schema: { type: 'string' },
        defaultValue: false,
      },
      accordian: 'Container',
    },
    boxShadow: {
      type: 'boxShadow',
      displayName: 'Box Shadow',
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] } },
      accordian: 'Container',
    },
    padding: {
      type: 'switch',
      displayName: 'Padding',
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] } },
      options: [
        { displayName: 'Default', value: 'default' },
        { displayName: 'None', value: 'none' },
      ],
      accordian: 'Container',
    },
  },
  exposedVariables: {
    isVisible: true,
    isDisabled: false,
    isLoading: false,
    selectedRow: {},
    changeSet: {},
    dataUpdates: [],
    isValid: true,
    pageIndex: 1,
    searchText: '',
    selectedRows: [],
    filters: [],
    lastExpandedRow: null,
    currentExpandedRows: [],
    selectedColumnHeader: {},
  },
  actions: [
    {
      handle: 'setPage',
      displayName: 'Set page',
      params: [
        {
          handle: 'page',
          displayName: 'Page',
          defaultValue: '{{1}}',
        },
      ],
    },
    {
      handle: 'selectRow',
      displayName: 'Select row',
      params: [
        { handle: 'key', displayName: 'Key' },
        { handle: 'value', displayName: 'Value' },
      ],
    },
    {
      handle: 'deselectRow',
      displayName: 'Deselect row',
    },
    {
      handle: 'selectRows',
      displayName: 'Select rows',
      params: [
        {
          handle: 'key',
          displayName: 'Key',
        },
        {
          handle: 'values',
          displayName: 'Values',
        },
      ],
    },
    {
      handle: 'deselectRows',
      displayName: 'Deselect rows',
      params: [
        {
          handle: 'key',
          displayName: 'Key',
        },
        {
          handle: 'values',
          displayName: 'Values',
        },
      ],
    },
    {
      handle: 'discardChanges',
      displayName: 'Discard Changes',
    },
    {
      handle: 'discardNewlyAddedRows',
      displayName: 'Discard newly added rows',
    },
    {
      displayName: 'Download table data',
      handle: 'downloadTableData',
      params: [
        {
          handle: 'type',
          displayName: 'Type',
          options: [
            { name: 'Download as Excel', value: 'xlsx' },
            { name: 'Download as CSV', value: 'csv' },
            { name: 'Download as PDF', value: 'pdf' },
          ],
          defaultValue: `{{Download as Excel}}`,
          type: 'select',
        },
      ],
    },
    {
      handle: 'selectAllRows',
      displayName: 'Select all rows',
    },
    {
      handle: 'deselectAllRows',
      displayName: 'Deselect all rows',
    },
    {
      handle: 'setFilters',
      displayName: 'Set filters',
      params: [{ handle: 'parameters', displayName: 'Parameters' }],
    },
    {
      handle: 'clearFilters',
      displayName: 'Clear filters',
    },
    {
      handle: 'setDisable',
      displayName: 'Set disable',
      params: [{ handle: 'disable', displayName: 'Value', defaultValue: '{{false}}', type: 'toggle' }],
    },
    {
      handle: 'setLoading',
      displayName: 'Set loading',
      params: [{ handle: 'loading', displayName: 'Value', defaultValue: '{{false}}', type: 'toggle' }],
    },
    {
      handle: 'setVisibility',
      displayName: 'Set visibility',
      params: [{ handle: 'visible', displayName: 'Value', defaultValue: '{{false}}', type: 'toggle' }],
    },
    {
      handle: 'setSort',
      displayName: 'Set sort',
      params: [
        { handle: 'columnKey', displayName: 'Column key' },
        {
          handle: 'direction',
          displayName: 'Order',
          options: [
            { name: 'Ascending', value: 'asc' },
            { name: 'Descending', value: 'desc' },
            { name: 'Auto', value: 'auto' },
          ],
          defaultValue: '{{asc}}',
          type: 'select',
        },
      ],
    },
    {
      handle: 'refreshTable',
      displayName: 'Refresh table',
    },
  ],
  definition: {
    others: {
      showOnDesktop: { value: '{{true}}' },
      showOnMobile: { value: '{{false}}' },
    },
    properties: {
      title: { value: 'Table' },
      visible: { value: '{{true}}' },
      loadingState: { value: '{{false}}' },
      dataSourceSelector: { value: 'rawJson' },
      data: {
        value:
          "{{ [ \n\t\t{ id: 1, name: 'Olivia Nguyen', email: 'olivia.nguyen@example.com', date: '15/05/2022', phone: 9876543210, interest: ['Reading', 'Traveling','Photography'], photo: 'https://reqres.in/img/faces/7-image.jpg' }, \n\t\t{ id: 2, name: 'Liam Patel', email: 'liam.patel@example.com', date: '20/09/2021', phone: 8765432109, interest: ['Cooking','Gardening','Hiking'], photo: 'https://reqres.in/img/faces/5-image.jpg' }, \n\t\t{ id: 3, name: 'Sophia Reyes', email: 'sophia.reyes@example.com', date: '01/01/2023', phone: 7654321098, interest: ['Music','Dancing','Crafting'], photo: 'https://reqres.in/img/faces/3-image.jpg' }, \n\t\t{ id: 4, name: 'Jacob Hernandez', email: 'jacob.hernandez@example.com', date: '10/11/2022', phone: 6543210987, interest: ['Reading', 'Traveling', 'Volunteering'], photo: 'https://reqres.in/img/faces/1-image.jpg' }, \n\t\t{ id: 5, name: 'William Sanchez', email: 'william.sanchez@example.com', date: '07/01/2021', phone: 4321098765, interest: ['Music', 'Dancing', 'Hiking'], photo: 'https://reqres.in/img/faces/4-image.jpg' }, \n\t\t{ id: 6, name: 'Ethan Morales', email: 'ethan.morales@example.com', date: '05/11/2021', phone: 2109876543, interest: ['Cooking', 'Traveling', 'Photography'], photo: 'https://reqres.in/img/faces/6-image.jpg' }, \n\t\t{ id: 7, name: 'Mia Tiana', email: 'mia.tiana@example.com', date: '21/11/2022', phone: 1098705217, interest: ['Music', 'Gardening', 'Hiking'], photo: 'https://reqres.in/img/faces/2-image.jpg' }, \n\t\t{ id: 8, name: 'Lucas Ramirez', email: 'lucas.ramirez@example.com', date: '31/03/2023', phone: 9876543210, interest: ['Reading', 'Dancing', 'Crafting'], photo: 'https://reqres.in/img/faces/9-image.jpg' }, \n\t\t{ id: 9, name: 'Alexander Vela', email: 'alexander.vela@example.com', date: '07/09/2022', phone: 7654321098, interest: ['Music','Gardening','Photography'], photo: 'https://reqres.in/img/faces/8-image.jpg' }, \n\t\t{ id: 10, name: 'Michael Reyes', email: 'michael.reyes@example.com', date: '25/12/2021', phone: 5432109876, interest: ['Cooking','Crafting','Volunteering'], photo: 'https://reqres.in/img/faces/10-image.jpg' } \n] }}",
      },
      useDynamicColumn: { value: '{{false}}' },
      columnData: {
        value:
          "{{[{name: 'email', key: 'email', id: '1'}, {name: 'Full name', key: 'name', id: '2', isEditable: true}]}}",
      },
      rowsPerPage: { value: '{{10}}' },
      serverSidePagination: { value: '{{false}}' },
      enableNextButton: { value: '{{true}}' },
      enablePrevButton: { value: '{{true}}' },
      totalRecords: { value: '{{10}}' },
      enablePagination: { value: '{{true}}' },
      serverSideSort: { value: '{{false}}' },
      serverSideFilter: { value: '{{false}}' },
      displaySearchBox: { value: '{{true}}' },
      showDownloadButton: { value: '{{true}}' },
      showFilterButton: { value: '{{true}}' },
      autogenerateColumns: { value: true, generateNestedColumns: true },
      isAllColumnsEditable: { value: '{{false}}' },
      columns: {
        value: [
          {
            name: 'id',
            key: 'id',
            id: 'e3ecbf7fa52c4d7210a93edb8f43776267a489bad52bd108be9588f790126737',
            autogenerated: true,
            fxActiveFields: [],
            columnSize: 30,
            columnType: 'string',
          },
          {
            name: 'photo',
            key: 'photo',
            id: 'f23b7d134b2e490ea41e3bb8eeb8c8e37472af243bf6b70d5af294482097e3a2',
            autogenerated: true,
            fxActiveFields: [],
            columnType: 'image',
            objectFit: 'contain',
            borderRadius: '100',
            columnSize: 70,
          },
          {
            name: 'name',
            key: 'name',
            id: '5d2a3744a006388aadd012fcc15cc0dbcb5f9130e0fbb64c558561c97118754a',
            autogenerated: true,
            fxActiveFields: [],
            columnSize: 130,
            columnType: 'string',
          },
          {
            name: 'email',
            key: 'email',
            id: 'afc9a5091750a1bd4760e38760de3b4be11a43452ae8ae07ce2eebc569fe9a7f',
            autogenerated: true,
            fxActiveFields: [],
            columnSize: 230,
            columnType: 'string',
          },
          {
            name: 'date',
            key: 'date',
            id: '27b75c8af9d34d1eaa1f9bb7f8f9f7b0abf1823e799748c8bb57e74f53b2c1dc',
            autogenerated: true,
            fxActiveFields: [],
            columnType: 'datepicker',
            isTimeChecked: false,
            dateFormat: 'DD/MM/YYYY',
            parseDateFormat: 'DD/MM/YYYY',
            isDateSelectionEnabled: true,
            columnSize: 130,
          },
          {
            name: 'mobile_number',
            key: 'mobile_number',
            id: '9c2e3c40572a4aefb8e179ee39a0e1ac9dc2b2e6634be56e1c05be13c3d1de56',
            autogenerated: true,
            fxActiveFields: [],
            columnType: 'number',
            columnSize: 140,
          },
          {
            name: 'interest',
            key: 'interest',
            id: 'f23b7d134b2e490ea41e3bb8eeb8c8e37472af243bf6b70d5af294482097e3a1',
            autogenerated: true,
            fxActiveFields: [],
            columnType: 'newMultiSelect',
            columnSize: 300,
            options: [
              {
                label: 'Reading',
                value: 'Reading',
              },
              {
                label: 'Traveling',
                value: 'Traveling',
              },
              {
                label: 'Photography',
                value: 'Photography',
              },
              {
                label: 'Music',
                value: 'Music',
              },
              {
                label: 'Cooking',
                value: 'Cooking',
              },
              {
                label: 'Crafting',
                value: 'Crafting',
              },
              {
                label: 'Volunteering',
                value: 'Volunteering',
              },
              {
                label: 'Gardening',
                value: 'Gardening',
              },
              {
                label: 'Dancing',
                value: 'Dancing',
              },
              {
                label: 'Hiking',
                value: 'Hiking',
              },
            ],
          },
        ],
      },
      showBulkUpdateActions: { value: '{{true}}' },
      disableSaveChanges: { value: '{{false}}' },
      disableAddNewRowSave: { value: '{{false}}' },
      showBulkSelector: { value: '{{false}}' },
      highlightSelectedRow: { value: '{{false}}' },
      columnSizes: { value: '{{({})}}' },
      actions: { value: [] },
      enabledSort: { value: '{{true}}' },
      defaultSortColumn: { value: '' },
      defaultSortDirection: { value: 'auto' },
      hideColumnSelectorButton: { value: '{{false}}' },
      defaultSelectedRow: { value: '{{{"id":1}}}' },
      showAddNewRowButton: { value: '{{true}}' },
      addNewRowIn: { value: 'dialog' },
      allowAddingMultipleRows: { value: '{{true}}' },
      showRefreshButton: { value: '{{false}}' },
      allowSelection: { value: '{{true}}' },
      visibility: { value: '{{true}}' },

      collapseWhenHidden: { value: '{{false}}' },
      disabledState: { value: '{{false}}' },
      dynamicHeight: { value: `{{false}}` },
      selectRowOnCellEdit: { value: '{{false}}' },
      enableExpandableRows: { value: '{{false}}' },
      expansionHeight: { value: '{{229}}' },
      disableRowDeselection: { value: '{{false}}' },
    },
    events: [],
    styles: {
      tableLook: { value: 'default' },
      columnTitleColor: { value: 'var(--cc-primary-text)' },
      columnBackgroundColor: { value: 'var(--cc-surface1-surface)' },
      containerBackgroundColor: { value: 'var(--cc-surface1-surface)' },
      rowBackgroundColor: { value: '' },
      textColor: { value: 'var(--cc-primary-text)' },
      selectedRowColor: { value: 'var(--cc-surface2-surface)' },
      columnHeaderWrap: { value: 'fixed' },
      headerCasing: { value: 'none' },
      actionButtonRadius: { value: '0' },
      cellSize: { value: 'regular' },
      borderRadius: { value: '6' },
      borderColor: { value: 'var(--cc-weak-border)' },
      tableType: { value: 'table-classic' },
      maxRowHeight: { value: 'auto' },
      maxRowHeightValue: { value: '{{0}}' }, // Setting it here as 0 since TableRowHeightInput component will set the value
      contentWrap: { value: '{{false}}' },
      boxShadow: { value: '0px 0px 0px 0px #00000090' },
      padding: { value: 'default' },
    },
  },
};
