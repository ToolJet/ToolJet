import { commonSelectors, cyParamName, dashboardCyName } from "Selectors/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";

export const dataSourceFolderSelectors = {
  createFolderIcon: '[data-cy="add-new-folder"]',
  emptyDataSourcePageText: '[data-cy="empty-ds-page-text"]',

  folderRow: (folderName) => `[data-cy="${dashboardCyName(folderName)}-row"]`,
  folderMembers: (folderName) => `[data-cy="${dashboardCyName(folderName)}-folder-items"]`,
  anyFolderMembers: '[data-cy$="-folder-items"]',

  modalTitle: '[data-cy="modal-title"]',
  folderModalTitle: (title) => `[data-cy="${cyParamName(title)}-title"]`,
  roleConflictModal: '.role-change-modal-content',
  errorModal: '.edit-role-modal',
  errorModalMessage: '.edit-role-modal [data-cy="modal-message"]',
  errorModalHeader: '.edit-role-modal [data-cy="modal-header"]',
  errorModalClose: '.edit-role-modal [data-cy="close-button"]',
  roleConflictModalClose: '.role-change-modal-content [data-cy="modal-close-button"]',
  modalCloseButton: '[data-cy="modal-close-button"]',
  folderNamePlaceholder: 'Folder name',
  folderNameInput: '[data-cy="datasource-folder-name-input"]',
  createFolderButton: '[data-cy="create-folder-button"]',
  renameFolderButton: '[data-cy="rename-folder-button"]',
  folderNameError: '[data-cy="folder-name-error-label"]',

  rowMenuMoveToFolder: '[data-cy="row-menu-move-to-folder"]',
  moveToFolderButton: '[data-cy="move-datasource-button"]',
  dataSourceToMove: '[data-cy="datasource-to-move"]',
  removeFromFolderButton: '[data-cy="remove-from-folder-button"]',
  dialog: '[role="dialog"]',

  dataSourceRow: (dataSourceName) => `[data-cy="${dashboardCyName(dataSourceName)}-row"]`,
  strayDataSourceRow: (dataSourceName) => `[data-cy="${dashboardCyName(dataSourceName)}-row"][aria-level="1"]`,

  pickerFolderHeader: (folderName) =>
    `[data-cy="ds-folder-${cyParamName(folderName)}"]`,
  pickerDataSourceCard: (dataSourceName) =>
    `[data-cy="${cyParamName(dataSourceName)}-add-query-card"]`,
  selectDataSourceOption: (dataSourceName) =>
    `[data-cy="ds-${cyParamName(dataSourceName)}"]`,
  addQueryPopoverButton: dataSourceSelector.editorDSPopover,
  addQueryPopoverSearch: 'input[placeholder="Search for data source"]',
  emptyPickerSearch: '[data-cy="gds-querymanager-search-bar"]',
  listQuery: dataSourceSelector.listQuery,
  queryRunButton: dataSourceSelector.queryCreateAndRunButton,

  cancelButton: commonSelectors.cancelButton,
};

export const dataSourceFolderPermissionSelectors = {
  resourceRow: '[data-cy="resource-data-source-folders"]',
  createCheckbox: '[data-cy="data-source-folder-create-checkbox"]',
  deleteCheckbox: '[data-cy="data-source-folder-delete-checkbox"]',
  // CE only — CE collapses create+delete into this single control
  crudCheckbox: '[data-cy="data-source-folder-crud-checkbox"]',

  granularAccessRow: '[data-cy="data-source-folder-granular-access"]',
  editGranularAccess: '[data-cy="edit-data-source-folder-granular-access"]',
  rowEditFolderRadio: '[data-cy="data-source-folder-edit-folder-radio"]',
  rowConfigureRadio: '[data-cy="data-source-folder-configure-radio"]',
  rowBuildWithRadio: '[data-cy="data-source-folder-build-with-radio"]',
  rowRestrictQueryRunCheckbox:
    '[data-cy="data-source-folder-restrict-query-run-checkbox"]',

  addDataSourceFolderButton: '[data-cy="add-data_source_folder-button"]',

  sharedModalEditFolderRadio: '[data-cy="edit-folder-permission-radio"]',
  sharedModalConfigureRadio: '[data-cy="configure-permission-radio"]',
  sharedModalBuildWithRadio: '[data-cy="build-with-permission-radio"]',
  sharedModalRestrictQueryRunCheckbox:
    '[data-cy="restrict-query-run-checkbox"]',
  sharedModalEditFolderLabel: '[data-cy="edit-folder-permission-label"]',
  sharedModalEditFolderHelperText: '[data-cy="edit-folder-permission-helper-text"]',
  sharedModalConfigureLabel: '[data-cy="configure-permission-label"]',
  sharedModalConfigureHelperText: '[data-cy="configure-permission-helper-text"]',
  sharedModalBuildWithLabel: '[data-cy="build-with-permission-label"]',
  sharedModalBuildWithHelperText: '[data-cy="build-with-permission-helper-text"]',
  sharedModalRestrictQueryRunLabel: '[data-cy="restrict-query-run-label"]',
  sharedModalRestrictQueryRunHelperText: '[data-cy="restrict-query-run-helper-text"]',
  // Derived from the resource name by the shared modal, not a fixed string.
  allResourcesLabel: '[data-cy="all-data-source-folders-label"]',
  sharedModalEnvironmentContainer: '[data-cy="environment-selection-container"]',
  sharedModalEnvironmentLabel: '[data-cy="environment-label"]',
  sharedModalComingSoonChip: '[data-cy="coming-soon-chip"]',
  sharedModalPermissionNameInput: '[data-cy="permission-name-input"]',
  sharedModalPermissionNameError: '[data-cy="permission-name-error"]',
  // These info-text data-cy values are generated from the copy, so they change with it.
  sharedModalAllResourcesInfoText:
    '[data-cy="this-will-select-all-data-source-folders-in-the-workspace-including-any-new-data-source-folders-created-info-text"]',
  sharedModalCustomInfoText: '[data-cy="custom-info-text"]',
  sharedModalConfirmButton: '[data-cy="confirm-button"]',
  sharedModalAllResourcesRadio: '[data-cy="all-apps-radio"]',
  sharedModalCustomRadio: '[data-cy="custom-radio"]',
  sharedModalResourcesContainer: '[data-cy="resources-container"]',
  // AppsSelect options render a checkbox + .select-option label; chips render .selected-value.
  sharedModalResourceOption: '.select-option',
  sharedModalSelectedResource: '.selected-value',
};
