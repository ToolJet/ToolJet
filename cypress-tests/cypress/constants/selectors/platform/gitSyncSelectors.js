
import { dashboardCyName } from "Selectors/common";

export const gitSyncSelectors = {
  wsBranchHeader: '[data-cy="workspace-branch-dropdown-header"]',
  // The dropdown button itself shows the current branch name.
  wsCurrentBranch: '[data-cy="workspace-branch-dropdown-header"]',
  wsBranchPopover: '[data-cy="workspace-branch-dropdown-popover"]',
  wsCreateBranchBtn: '[data-cy="workspace-create-branch-btn"]',
  wsSwitchBranchBtn: '[data-cy="workspace-switch-branch-btn"]',
  enableBranchingBtn: '[data-cy="enable-branching-btn"]',

  branchNameInput: '[data-cy="branch-name-input"]',
  createBranchButton: '[data-cy="create-branch-button"]',
  branchNameError: ".form-error-message",

  switchBranchSearch: '[data-cy="workspace-branch-search-input"]',
  switchBranchItem: (name) => `[data-cy="workspace-branch-list-item-${name}"]`,
  switchCreateBranchBtn: '[data-cy="workspace-create-branch-from-modal-btn"]',

  importBranchButton: '[data-cy="import-branch-button"]',

  wsPullButton: '[data-cy="workspace-git-pull-button"]',
  wsCommitButton: '[data-cy="workspace-git-commit-button"]',
  wsSyncDataSourcesButton: '[data-cy="workspace-git-sync-datasources-button"]',

  gitModalTitle: '[data-cy="modal-title"]',
  commitMessageInput: '[data-cy="commit-message-input"]',
  commitButton: '[data-cy="commit-button"]',
  pullButton: '[data-cy="pull-button"]',
  // Single-branch editors open a Push/Pull modal; the Pull tab has no data-cy.
  pullTab: ".push-pull-tabs .tab-pull button",
  viewLatestCommitLabel: '[data-cy="view-latest-commit-label"]',

  // shared across modals
  cancelButton: '[data-cy="cancel-button"]',

  lockedBanner: '[data-cy="locked-branch-banner"]',
  lifecycleCta: '[data-cy="lifecycle-cta-button"]',

  editorBranchHeader: '[data-cy="branch-dropdown-header"]',
  saveVersionBtn: '[data-cy="save-version-btn"]',
  versionNameInput: '[data-cy="version-name-input-field"]',
  createVersionSaveBtn: '[data-cy="create-version-save-button"]',
  workflowVersionSelect: '[data-cy="workflow-version-select"]',

  appCard: (name) => `[data-cy="${dashboardCyName(name)}-row"]`,
  rowEditButton: '[data-cy$="-edit-button"]',
  // The row's push-to-git button has no data-cy.
  unsyncedBadge: 'button[aria-label="Click to push app to git"]',
  versionLockBanner: '[data-cy="version-lock-banner"]',

  pushAppsModal: ".git-sync-modal",
  pushAppsModalTitle: '[data-cy="push-apps-modal-title"]',
  pushAppsBranchInput: '[data-cy="push-apps-branch-input"]',
  pushAppsCreateBranch: '[data-cy="push-apps-create-branch"]',
  pushAppsSubmit: '[data-cy="push-apps-submit"]',

  pullConflictModal: ".pull-conflict-modal",
  conflictTitle: ".conflict-title",
  conflictCategoryTitle: ".conflict-category-title",
  conflictRowHeader: ".conflict-row-header",
  conflictRowCheckbox: ".conflict-row-checkbox",
  conflictItem: ".conflict-item",
  conflictSyncSelectedBtn: '[data-cy="conflict-sync-selected-button"]',

  createNewAppButton: '[data-cy="add-new-blank-app"]',
  importDropdownToggle: '[data-cy="page-header-more-actions"]',
  chooseFromTemplateButton: '[data-cy="more-actions-create-from-template"]',
  importFromDeviceOption: '[data-cy="more-actions-import-from-device"]',
  importFromGitOption: '[data-cy="more-actions-import-from-git"]',
  dashboardSearchInput: '[data-cy="search-input"]',

  workflowRunButton: '[data-cy="workflow-run-button"]',
  workflowGitButton: '[data-cy="workflow-git-commit-button"]',
  workflowLogsPanel: '[data-cy="logs-panel"]',
  versionSwitcherButton: '[data-cy="version-switcher-button"]',
  developmentEnvName: '[data-cy="development-environment-name"]',
  versionRowSaveButton: '[data-cy$="-save-version-button"]',
  versionRowDraftTag: '[data-cy$="-draft-tag"]',
};
