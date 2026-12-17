import { cyParamName } from "Selectors/common";

export const appVersionSelectors = {
  appVersionLabel: '[data-cy="app-version-label"]',
  currentVersionField: (versionText) => {
    return `[data-cy="${cyParamName(versionText)}-current-version-text"]`;
  },
  createVersionLink: '[data-cy="create-version-link"]',
  createVersionTitle: '[data-cy="create-version-title"]',
  createNewVersion: '[data-cy="create-new-version-title"]',
  versionNamelabel: '[data-cy="version-name-label"]',
  appVersionMenuField:
    '[data-cy="app-version-selector"] .react-select__indicators',
  versionNameInputField: '[data-cy="version-name-input-field"]',
  createVersionFromLabel: '[data-cy="create-version-from-label"]',
  createVersionInputField: '[data-cy="create-version-from-input-field"]',
  createNewVersionButton: '[data-cy="create-new-version-button"]:last',
  appVersionContentList: ".react-select__menu-list",
};
export const exportAppModalSelectors = {
  selectVersionTitle: '[data-cy= "select-a-version-to-export-title"]',
  currentVersionSection: '[data-cy="current-version-section"]',
  currentVersionLabel: '[data-cy="current-version-label"]',
  noOtherVersionText: '[data-cy="no-other-versions-found-text"]',
  exportAllButton: '[data-cy="export-all-button"]',
  exportSelectedVersionButton: '[data-cy="export-selected-version-button"]',
  modalCloseButton: '[data-cy="modal-close-button"]',
  exportTableSchemaCheckbox: '[data-cy="export-tooljet-table-schema-checkbox"]',
  otherVersionSection: '[data-cy="other-version-section"]',
  versionText: (versionText) => {
    return `[data-cy$="version-section"] label:contains("${versionText}")`;
  },
  versionRadioButton: (versionText) => {
    return `[data-cy="${cyParamName(versionText)}-radio-button"]`;
  },
  versionCreatedTime: (versionText) => {
    return `div:has(> [data-cy="${cyParamName(versionText)}-radio-button"]) :contains("Created on"):last`;
  }
};

export const importSelectors = {
  // Import sits in the page header's More actions menu on the redesigned dashboards.
  dropDownMenu: '[data-cy="page-header-more-actions"]',
  importAnApplication: '[data-cy="import-an-application"]',
  importOptionLabel: '[data-cy="more-actions-import-from-device"]',
  importOptionInput: '[data-cy="import-option-input"]',
  importAppTitle: '[data-cy="import-app-title"]',
  // Import dialog submit on the Apps dashboard (`import-<app type>-button`).
  importAppButton: '[data-cy="import-front-end-button"]',
};
