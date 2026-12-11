export const workflowsText = {
  runjs: "runjs1",
  workflowNode: "workflows1",
  postgresqlNodeName: "postgresql1",
  restapiNodeName: "restapi1",
  harperdbNodeName: "harperdb1",
  runjsInputField: "runjs-input-field",
  pgsqlQueryInputField: "query-input-field",
  harperdbInputField: "sql_query-input-field",
  restapiUrlInputField: "url-input-field",
  workflowNameInputField: "workflow-name-input",
  exportWFOption: "export-workflow",
  jsonKeyPlaceholder: "key",
  jsonValuePlaceholder: "your value",
  workflowRunhelperText: "A few seconds ago",
  responseNodeKey: "data",
  responseNodeLabel: "Response",
  responseNodeName: "response1",
  runjsNodeLabel: "Run JavaScript code",
  runpyNodeLabel: "Run Python code",
  runpy: "runpy1",
  runpyInputField: "runpy",
  runpyNodeCode: "21 * 2",
  runpyResponseNodeQuery: "return runpy1.data",
  runpySyntaxErrorCode: "x = = 1",
  addJsLibraryButton: "Add javascript library",
  addSelectedLibrariesButton: "Add selected libraries",
  modifyPackageJsonButton: "Modify package.json",
  jsLibraryName: "is-odd",
  addPythonLibraryButton: "Add python library",
  modifyRequirementsButton: "Modify requirements.txt",
  pythonPackageName: "six",
  pythonRequirement: "six==1.16.0",
  pythonPackageUsageCode: "__import__('six').PY3",
  jsLibraryUsageCode: "return require('is-odd')(3)",
  brokenPackageJson: '{"dependencies": {"tj-no-such-package-0000": "9.9.9"}}',
  workflowNodeLabel: "Run Workflow",
  tooljetDbNodeLabel: "Tooljet Database",
  tooljetDbNode: "tooljetdb1",
  tooljetDbResponseNodeQuery: "return tooljetdb1.data",
  tooljetDbListRows: "List rows",
  tooljetDbCreateRow: "Create row",
  runjsNodeCode: "return startTrigger.params",
  responseNodeQuery: "return runjs1.data",
  runjsNodeQueryForLargedataSet:
    "const bigArray = new Array(30000).fill(null).map((_, i) => 'test' + (i + 1)); const result = new Object(); result.data = bigArray; return result;",

  responseNodeExpectedValueTextForLargeDataset: "test1",
  workflowResponseNodeQuery: "return workflows1.data",
  responseNodeExpectedValueText: "your value",
  longStringJsonText:
    "ToolJet is an AI-native open-source low-code platform for building and deploying internal tools and business applications with minimal effort",
  // Self-contained, so the result doesn't depend on what the shared test
  // database happens to contain.
  postgresNodeQuery: "SELECT current_database() AS database_name;",
  postgresResponseNodeQuery: "return postgresql1.data",
  // The database createPostgresDataSource connects to.
  postgresExpectedValue: "postgres",

  restApiUrl: "http://9.234.17.31:8000/delay/10s",
  restApiResponseNodeQuery: "return restapi1.data",
  restApiExpectedValue: "<!DOCTYPE html>",

  harperDbNodeQuery: "SELECT * FROM tooljet_harper.tooljet_table;",
  harperDbNode: /sql/i,
  harperDbResponseNodeQuery: "return harperdb1.data",
  harperDbExpectedValue: "Test Record 3",
  harperDbPluginName: "HarperDB",

  runjsCodeForWebhooks: 'return "Verifying webhooks response"',
  runjsExpectedValueForWebhooks: "Verifying webhooks response",
  expectedStatusCodeText: 200,
  exportFixturePath: "cypress/fixtures/exportedApp.json",
  workflowLabel: "Workflow",

  // Workflow card menu copy. Workflow-specific — do NOT substitute the app
  // strings in Texts/common ("Delete app", "Clone app"): they do not render on a
  // workflow card.
  renameWorkflowOption: "Rename workflow",
  changeIconOption: "Change Icon",
  exportWorkflowOption: "Export workflow",
  deleteWorkflowOption: "Delete workflow",
  // No clone control renders on a workflow card. Both possible spellings are
  // asserted absent.
  cloneAppOption: "Clone app",
  cloneWorkflowOption: "Clone workflow",

  // Folder delete confirmation. The trailing sentence says "Apps ... will not be
  // deleted" even on the workflows dashboard, so only the stable prefix is
  // asserted.
  folderDeletePrefix: (folderName) =>
    `Are you sure you want to delete the folder ${folderName}?`,

  llmAgentFixturePath:
    "cypress/fixtures/templates/workflows/workflow_llm_agent_node-export-1781268843647.json",
  marketplacePluginsToBeInstalled: "Marketplace plugins to be installed",
  agentExecutionFailed: "Agent execution failed",

  // Server gate and engine messages asserted by the API-level specs.
  workflowDisabledError: "Workflow is disabled or does not exist",
  webhookDisabledError: "Webhook endpoint disabled or doesn't exists",
  invalidTokenError: "Invalid authentication token",
  workflowNotFoundError: "Workflow doesn't exists",
  noReleasedVersionError: "No released version found for this workflow",
  invalidEnvironmentError: "Invalid environment",
  loopNotArrayError: "Loop array did not resolve into an array",
  releaseNeedsProductionError:
    "You can only release when the version is promoted to production",
  invalidScheduleError: "Invalid interval configuration",
  responseStatusError: (code, reason) =>
    `Workflow failed due to HTTP status code: ${code} ${reason}`,
  versionLockedText: "This version is locked",
};
