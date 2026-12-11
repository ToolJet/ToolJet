export const cyParamName = (paramName = "") => {
  return String(paramName).toLowerCase().replace(/\s+/g, "-");
};

export const workflowSelector = {
  deleteWorkFlowOption: "[data-cy=delete-workflow-card-option]",
  globalWorkFlowsIcon: '[data-cy="icon-workflows"]',
  createWorkFlowsButton: '[data-cy="create-workflow"]',
  workflowsCreateButton: "[data-cy='create-new-workflows-button']",
  workflowRunButton: '[data-cy="workflow-run-button"]',
  workflowLogs: '[data-cy="Logs"] .text span',
  startNode: '[data-cy="start-node"]',
  startNodeHandleRight: '[data-cy="start-node-handle-right"]',
  optionsColumn: '[data-cy="options-column"]',
  importWorkFlowsOption: '[data-cy="import-dropdown-menu"]',
  importWorkFlowsLabel: '[data-cy="import-option-label"]',
  importWorkFlowsButton: '[data-cy="import-workflow"]',
  runjsInputField:
    '[data-cy="runjs-input-field"] .cm-content[contenteditable="true"]',
  pgsqlQueryInputField: '[data-cy="query-input-field"]',
  parametersInputField: '[data-cy="parameters-input-field"]',
  restapiUrlInputField: '[data-cy="url-input-field"]',
  workFlowNameInputField: '[data-cy="workflow-name-input"]',
  // Rename modal submit. The modal derives this from its action label, so it is
  // `rename-workflow` here and `rename-app` on the apps dashboard.
  renameWorkflowButton: '[data-cy="rename-workflow"]',
  responseNodeOutput: '[data-cy="response1-node-name"]',
  workflowTriggerIcon: '[data-cy="icon-trigger"]',
  workflowWebhookListRow: '[data-cy="webhook-list-row"]',
  workflowWebhookToggle: '[data-cy="webhook-toggle"]',
  workflowTokenEyeIcon: '[data-cy="workflow-token-eye-icon"]',
  workflowEndpointUrl: '[data-cy="endpoint-url-field"]',
  workflowTokenField: '[data-cy="workflow-token-field"]',
  showDSPopoverButton: '[data-cy="show-ds-popover-button"]',
  workflowDataSourceOption: '[data-cy="ds-workflowsdefault"]',
  queryRenameInput: '[data-cy="query-rename-input"]',
  workflowDropdown: '[data-cy="workflow-dropdown"]',
  workflowSelectInput: 'input[id*="react-select"]',
  workflowSelectOption: '[class*="workflow-select"]',
  allWorkflowsLink: '[data-cy="all-workflows-link"]',

  nodeName: (nodeName) => `[data-cy="${cyParamName(nodeName)}-node"]`,

  inputField: (fieldName) =>
    `[data-cy="${cyParamName(fieldName)}"] .cm-content[contenteditable="true"]`,

  simpleInputField: (fieldName) => `[data-cy="${cyParamName(fieldName)}"]`,
  nodeHandleRight: (node) => `[data-cy="${node}-node-handle-right"]`,

  canvasEdge: ".react-flow__edge",
  // Rows of the selected run in the logs panel; failed rows carry .log-red.
  workflowLogErrorRow: '[data-cy="options-column"] .log-red',
  logsPanel: '[data-cy="logs-panel"]',
  runLogRow: '[data-cy="Logs"]',
  leftSidebarIcon: (option) => `[data-cy="icon-${option}"]`,
  librarySearchInput: '.library-search-modal input[placeholder="Search libraries"]',
  libraryResult: ".library-search-modal .library-content",
  installedLibraryName: ".libraries-container .library-name",
  jsDependencySection: ".libraries-container .language-section:contains('Javascript') .dependency-header",
  libraryModalEditor: ".library-search-modal .codehinter-section",
  // A step in the nodes column of the selected run, e.g. runjs1-node-name.
  runNodeName: (nodeName) => `[data-cy="${nodeName}-node-name"]`,
  runNodeTab: (tab) => `[data-cy="tab-${tab}"]`,

  // The shared card-menu popover body. Needed to assert an option is ABSENT —
  // appCardOptions(text) builds a per-option selector, which cannot express
  // "no clone control exists".
  cardOptions: '[data-cy="card-options"]',
  workflowEnableToggle: '[data-cy="workflow-enable-toggle"] input',
  versionLockBanner: '[data-cy="version-lock-banner"]',
  versionLockInfoText: '[data-cy="version-lock-info-text"]',
  createDraftLink: '[data-cy="create-draft-link"]',
  confirmYesButton: '[data-cy="yes-button"]',
};
