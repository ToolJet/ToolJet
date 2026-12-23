import { commonSelectors } from "Selectors/common";
import { groupsSelector } from "Selectors/platform/manageGroups";
import { dataSourceFolderPermissionSelectors, dataSourceFolderSelectors } from "Selectors/platform/dataSourceFolders";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";

// group page: ToolJet Database granular row, its add/edit modal and the workspace Create/Delete boxes
export const tjdbGroupSelectors = {
  addTjdbButton: '[data-cy="add-tooljet_db_table-button"]',
  tjdbRow: '[data-cy="tjdb-granular-access"]',
  tjdbRowEdit: '[data-cy="tjdb-edit-radio"]',
  tjdbRowEditHelper: '[data-cy="tjdb-edit-helper-text"]',
  tjdbRowBuildWithHelper: '[data-cy="tjdb-build-with-helper-text"]',
  tjdbRowRestrict: '[data-cy="tjdb-restrict-query-run-checkbox"]',
  tjdbRowEditButton: '[data-cy="edit-tjdb-granular-access"]',
  modalEdit: groupsSelector.editPermissionRadio,
  modalBuildWith: '[data-cy="build-with-tjdb-radio"]',
  modalRestrict: dataSourceFolderPermissionSelectors.sharedModalRestrictQueryRunCheckbox,
  modalCancel: commonSelectors.cancelButton,
  configurePermissionRadio: groupsSelector.configureDatasourceradio,
  tablePickerOption: '[role="option"], .react-select__option, [class*="option"]', // options carry no data-cy
  createBox: '[data-cy="tjdb-create-checkbox"]',
  createLabel: '[data-cy="tjdb-create-label"]',
  createHelper: '[data-cy="tjdb-create-helper-text"]',
  deleteBox: '[data-cy="tjdb-delete-checkbox"]',
  deleteLabel: '[data-cy="tjdb-delete-label"]',
  deleteHelper: '[data-cy="tjdb-delete-helper-text"]',
  dataSourceRow: '[data-cy="datasource-granular-access"]',
  dataSourceConfigure: groupsSelector.datasourcesConfigureRadio,
  dataSourceConfigureHelper: '[data-cy="datasource-configure-helper-text"]',
  roleChangeModal: dataSourceFolderSelectors.roleConflictModal,
  userOptionCheckbox: '.select-search__row .item-renderer [type="checkbox"]', // no data-cy on the user options
};

// app editor query panel and released app
export const tjdbQuerySelectors = {
  preview: dataSourceSelector.queryPreviewButton,
  previewContent: '[data-cy="preview-content"]',
  tablePicker: '.tooljetdb-table-picker [data-cy="show-ds-popover-button"]',
  popoverButton: '[data-cy="show-ds-popover-button"]',
  popover: ".popover", // the table and relation pickers render in a popover without a data-cy
  joiningPicker: '[data-cy="tjdb-joining-table-picker"]',
  queryDetails: ".tooljetdb-query-details",
  queryListItem: dataSourceSelector.listQuery,
  queriesButton: '[data-cy="left-sidebar-queries-button"]',
};

// Database page parts without a constant in the ToolJet Database selectors
export const tjdbPageSelectors = {
  textButton: "button", // the drawer's "Run in <environment>" buttons have no data-cy
};

// export modal
export const tjdbExportSelectors = {
  modalCheckbox: 'input[type="checkbox"]', // the export modal checkboxes have no data-cy
};
