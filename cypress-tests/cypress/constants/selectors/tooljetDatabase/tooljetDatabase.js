// elements without a data-cy are addressed by class or text and noted inline

// Hooks built from a label or name: lower-cased, every other character run becomes a hyphen.
const hookName = (label) =>
  String(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const tooljetDatabaseSelectors = {
  // table list
  addTableButton: '[data-cy="add-table-button"]',
  tableItem: (name) => `[data-cy="${name}-table"]`,
  tableName: (name) => `[data-cy="${name}-table-name"]`,
  tableKebabIcon: '[data-cy="table-kebab-icon"]',
  renameTableOption: '[data-cy="rename-table-option"]',
  exportSchemaOption: '[data-cy="export-schema-option"]',
  exportCsvOption: '[data-cy="export-csv-option"]',
  deleteTableOption: '[data-cy="delete-table-option"]',
  deleteTableModal: '[data-cy="delete-table-modal"]',
  deleteTableConfirm: '[data-cy="delete-table-modal-confirm"]',

  // create / edit table drawer
  tableNameInput: '[data-cy="table-name-input-field"]',
  createButton: '[data-cy="create-button"]',
  saveChangesButton: '[data-cy="save-changes-button"]',

  // table grid
  columnHeader: (name) => `[data-cy="${name}-column-header"]`,
  totalRecords: '[data-cy="total-records-section"]',
  // the empty-table message has no data-cy of its own; it sits in the table area under the grid
  tableArea: '[data-cy="tjdb-table-area"]',
  // an empty table shows a second "Add data" in its empty state, so use the toolbar's
  addNewDataButton: '[data-cy="data-toolbar"] [data-cy="add-new-data-button"]',
  addNewRowOption: '[data-cy="add-new-row-option"]',
  bulkUploadOption: '[data-cy="bulk-upload-data-option"]',
  seedDataOption: '[data-cy="seed-data-sql-option"]',
  rowOf: (rowId) => `[data-cy="id-${rowId}-column-id-table-cell"]`,
  rowCheckboxOf: (rowId) => `[data-cy="id-${rowId}-select-checkbox"]`,
  editRowButton: '[data-cy="edit-row-button"]',
  deleteRowsButton: '[data-cy="delete-row-records-button"]',
  deleteRowsConfirm: '[data-cy="delete-rows-confirm-button"]',
  rowInput: (column) => `[data-cy="${column}-input-field"]`,
  cell: (rowId, column) => `[data-cy="id-${rowId}-column-${column}-table-cell"]`,

  // filter and sort
  filterButton: '[data-cy="filter-button"]',
  filterPopover: '[data-cy="filter-section"]',
  filterAddButton: '[data-cy="filter-add-button"]',
  filterClearAllButton: '[data-cy="filter-clear-all-button"]',
  filterApplyButton: '[data-cy="filter-apply-button"]',
  filterColumn: '[data-cy="select-column-field"]',
  filterOperation: '[data-cy="select-operation-field"]',
  filterValue: '[data-cy="value-input-field"]',
  sortButton: '[data-cy="sort-button"]',
  sortColumn: '[data-cy="select-column-field"]',
  sortOrder: '[data-cy="select-order-field"]',
  sortPopover: '[data-cy="sort-section"]',
  sortApplyButton: '[data-cy="sort-apply-button"]',
  columnCells: (column) => `[data-cy$="-column-${column}-table-cell"]`,

  // bulk upload, export and seed SQL
  bulkUploadFileInput: '[data-cy="input-field-bulk-upload"]',
  uploadDataButton: '[data-cy="upload-data-button"]',
  exportCsvModal: '[data-cy="export-csv-modal"]',
  exportCsvEnvironment: (name) => `[data-cy="export-csv-${name}-option"]`,
  exportCsvConfirm: '[data-cy="export-csv-modal-confirm"]',
  seedSqlEditor: '[data-cy="seed-data-sql-textarea"] .cm-content',

  // table list search
  // The tables panel search is always visible; there is no search icon to click first.
  searchInput: '[data-cy="tables-search-bar"]',

  // columns
  addColumnPlus: '[data-cy="add-column-button"]',
  columnMenuIcon: '[data-cy="column-menu-icon"]',
  columnNameInput: '[data-cy="column-name-input-field"]',
  dataTypeDropdown: '[data-cy="data-type-dropdown-section"]',
  // options of the selects (data type, filter and sort fields, relation fields) render in a portal listbox
  dropdownOption: '[role="option"]',
  option: (label) => `[data-cy="${hookName(label)}-option"]`,
  editColumnOption: '[data-cy="edit-column-option"]',
  deleteColumnOption: '[data-cy="delete-column-option"]',
  defaultValueInput: '[data-cy="default-value-input-field"]',
  omittedTypesFooter: '[data-cy="data-type-omitted-footer"]',
  addRelationButton: '[data-cy="add-relation-button"]',
  relationForm: '[data-cy="relation-form"]',
  relationField: (label) => `[data-cy="relation-${hookName(label)}-select"]`,
  relationSaveButton: '[data-cy="relation-save-button"]',
  tableNameError: '[data-cy="table-name-error"]',
  drawerFooterNote: '[data-cy="drawer-footer-note"]',
  migrationBackupWarning: '[data-cy="migration-backup-warning"]',

  // schema migration confirmation
  migrationModal: '[data-cy="migration-confirm-modal"]',
  migrationChanges: '[data-cy="migration-changes-list"]',
  migrationRun: '[data-cy="migration-confirm-run"]',

  // environments and migration history
  switcherButton: '[data-cy="header-environment-select"]',
  historyButton: '[data-cy="migration-history-button"]',
  newMigrationButton: '[data-cy="new-migration-button"]',
  migrationTitleInput: '[data-cy="migration-confirm-title-input"]',
  migrationSqlEditor: '[data-cy="migration-confirm-sql-editor"] .cm-content',
  // a disabled environment row carries aria-disabled="true"
  environmentMenu: '[role="menu"]',
  environmentOption: (name) => `[data-cy="${hookName(name)}-list-item"]`,
  drawer: '[data-cy="migration-history-drawer"]',
  drawerStatus: '[data-cy="migration-history-status"]',
  drawerRow: '[data-cy="migration-history-row"]',
  drawerTab: '[data-cy^="migration-history-tab-"]',
};
