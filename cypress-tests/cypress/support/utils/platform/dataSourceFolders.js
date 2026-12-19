import { commonQuerySelectors, commonSelectors, cyParamName } from "Selectors/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import {
  dataSourceFolderPermissionSelectors as dsFolderPerm,
  dataSourceFolderSelectors as dsFolder,
} from "Selectors/platform/dataSourceFolders";
import { groupsSelector } from "Selectors/platform/manageGroups";
import {
  chooseRowAction,
  dashboardRow,
  expandDashboardFolder,
  itemsDashboardSelector,
  pickDashboardFolder,
} from "Support/utils/platform/itemsDashboard";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";

/**
 * @tjType   dataSourcesList.open
 * @tjBlock  access
 * @tjUsage  openDataSourcesList()
 */
export const openDataSourcesList = () => {
  cy.intercept({ method: "GET", pathname: "/api/v2/data-sources" }).as("dataSourceList");
  cy.visit(`/${Cypress.env("workspaceSlug")}`);
  cy.get(commonSelectors.globalDataSourceIcon, { timeout: 50000 }).click();
  cy.wait("@dataSourceList").its("response.statusCode").should("eq", 200);
  cy.contains(commonSelectors.pageSectionHeader, "Data sources", { timeout: 50000 }).should("be.visible");
  cy.get("main").should(($main) => {
    const rows = [...$main.find('[role="row"]')];
    expect(rows.every((row) => row.innerText.trim().length > 0), "no skeleton rows left").to.equal(true);
  });
};

/**
 * @tjType   dataSourceFolder.create
 * @tjBlock  access
 * @tjUsage  uiCreateDataSourceFolder(folderName)
 */
export const uiCreateDataSourceFolder = (folderName) => {
  cy.get(dsFolder.createFolderIcon).click();
  cy.clearAndType(dsFolder.folderNameInput, folderName);
  cy.get(dsFolder.createFolderButton).click();
  cy.verifyToastMessage(commonSelectors.toastMessage, "Folder created successfully!");
};

/**
 * @tjType   dataSourceFolder.rename
 * @tjBlock  access
 * @tjUsage  uiRenameDataSourceFolder(folderName, renamed)
 */
export const uiRenameDataSourceFolder = (folderName, newName) => {
  chooseRowAction(folderName, "Rename folder");
  cy.clearAndType(dsFolder.folderNameInput, newName);
  cy.get(dsFolder.renameFolderButton).click();
  cy.verifyToastMessage(commonSelectors.toastMessage, "Folder renamed successfully!");
};

/**
 * @tjType   dataSourceFolder.delete
 * @tjBlock  access
 * @tjUsage  uiDeleteDataSourceFolder(folderName)
 */
export const uiDeleteDataSourceFolder = (folderName) => {
  chooseRowAction(folderName, "Delete folder");
  cy.get(itemsDashboardSelector.dialogMessage).should(
    "have.text",
    "Deleting this folder will only delete the folder and not the data sources in it. This action is irreversible. Are you sure you want to continue?"
  );
  cy.get(itemsDashboardSelector.deleteFolderButton).click();
  cy.verifyToastMessage(commonSelectors.toastMessage, "Folder deleted successfully!");
};

/**
 * @tjType   dataSourceFolderExists.verify
 * @tjBlock  access
 * @tjUsage  uiVerifyDataSourceFolderExists(folderName)
 */
export const uiVerifyDataSourceFolderExists = (folderName, shouldExist = true) =>
  cy.get(dsFolder.folderRow(folderName)).should(shouldExist ? "exist" : "not.exist");

/**
 * @tjType   folderExpanded.ensure
 * @tjBlock  access
 * @tjUsage  uiEnsureFolderExpanded(folderName, dataSourceName)
 */
export const uiEnsureFolderExpanded = (folderName) => expandDashboardFolder(folderName);

/**
 * @tjType   dataSourceFolderEmpty.verify
 * @tjBlock  access
 * @tjUsage  uiVerifyFolderEmpty(folderName)
 */
export const uiVerifyFolderEmpty = (folderName) => {
  expandDashboardFolder(folderName);
  cy.get(dsFolder.folderMembers(folderName)).should("have.text", "No data sources in this folder");
};

// Opens a listed data source through its row's Edit (or, when read-only, View) button.
/**
 * @tjType   dataSource.open
 * @tjBlock  access
 * @tjUsage  uiOpenDataSource(dataSourceName)
 */
export const uiOpenDataSource = (dataSourceName) => {
  dashboardRow(dataSourceName).realHover();
  cy.get(itemsDashboardSelector.rowViewButton(dataSourceName)).should("be.visible").click();
};

/**
 * @tjType   moveDataSourceModal.open
 * @tjBlock  access
 * @tjUsage  uiOpenMoveDataSourceModal(two)
 */
export const uiOpenMoveDataSourceModal = (dataSourceName) => {
  chooseRowAction(dataSourceName, "Move to folder");
  cy.get(itemsDashboardSelector.folderPicker).should("be.visible");
};

// Submits the move and yields the membership call, so a caller can assert a refusal too.
/**
 * @tjType   dataSourceToFolder.move
 * @tjBlock  access
 * @tjUsage  uiMoveDataSourceToFolder(dataSourceName, folderName)
 */
export const uiMoveDataSourceToFolder = (dataSourceName, folderName) => {
  uiOpenMoveDataSourceModal(dataSourceName);
  pickDashboardFolder(folderName);
  cy.intercept("POST", "/api/folder-data-sources*").as("moveIntoFolder");
  cy.get(dsFolder.moveToFolderButton).should("be.enabled").click();
  return cy.wait("@moveIntoFolder");
};

// The data source's folder must be expanded.
/**
 * @tjType   dataSourceFromFolder.remove
 * @tjBlock  access
 * @tjUsage  uiRemoveDataSourceFromFolder(dataSourceName)
 */
export const uiRemoveDataSourceFromFolder = (dataSourceName) => {
  chooseRowAction(dataSourceName, "Remove from folder");
  cy.intercept("PUT", "/api/folder-data-sources/*").as("moveOutOfFolder");
  cy.get(dsFolder.removeFromFolderButton).click();
  cy.wait("@moveOutOfFolder").its("response.statusCode").should("eq", 200);
  cy.verifyToastMessage(commonSelectors.toastMessage, "Datasource removed from folder.");
  cy.get(dsFolder.dialog).should("not.exist");
};

export const QUERY_RUN_BLOCKED_MESSAGE =
  "You do not have permission to run queries on this data source";

// A blocked run is not an HTTP error: the run reports status failed with the restriction message.
export const verifyQueryRunBlocked = (body) => {
  expect(body.status, "query run status").to.equal("failed");
  expect(body.data?.responseObject?.responseBody).to.equal(QUERY_RUN_BLOCKED_MESSAGE);
};

// Only the permission gate is under test — the dummy URL's own reachability is not, so "allowed".
export const verifyQueryRunAllowed = (body) => {
  const refusal = body.data?.responseObject?.responseBody;
  expect(refusal, "query run is not refused by the restriction").to.not.equal(
    QUERY_RUN_BLOCKED_MESSAGE
  );
};

const restApiQueryOptions = (runOnPageLoad = false) => ({
  method: "get",
  url: "",
  url_params: [],
  headers: [],
  cookies: [],
  body: [],
  json_body: null,
  body_toggle: false,
  runOnPageLoad,
});

/**
 * @tjType   appWithQuery.create
 * @tjBlock  access
 * @tjUsage  apiCreateAppWithQuery(`denybias-app-${testId}`, dataSourceId, queryName)
 */
export const apiCreateAppWithQuery = (appName, dataSourceId, queryName, runOnPageLoad = false) => {
  let appId, versionId;
  return cy
    .apiCreateApp(appName)
    .then(() => {
      appId = Cypress.env("appId");
      return cy.apiGetAppData(appId);
    })
    .then((app) => {
      versionId = app.editing_version.id;
      Cypress.env("editingVersionId", versionId);
      Cypress.env("environmentId", app.editorEnvironment.id);
      return cy.apiCreateQuery(dataSourceId, versionId, queryName, "restapi", restApiQueryOptions(runOnPageLoad));
    })
    .then(() => ({ appId, versionId }));
};

/**
 * @tjType   releasedAppWithQuery.create
 * @tjBlock  access
 * @tjUsage  apiCreateReleasedAppWithQuery(appName, appName, dataSourceId, queryName)
 */
export const apiCreateReleasedAppWithQuery = (appName, slug, dataSourceId, queryName) =>
  apiCreateAppWithQuery(appName, dataSourceId, queryName, true).then(({ appId, versionId }) => {
    cy.apiSaveAppVersion(appId, versionId, "v1");
    cy.apiPromoteAppVersion(Cypress.env("environmentId"), appId);
    cy.then(() => cy.apiPromoteAppVersion(Cypress.env("stagingEnvId"), appId));
    cy.apiReleaseApp(appName);
    cy.apiAddAppSlug(appName, slug);
    return cy.wrap({ appId, versionId });
  });

/**
 * @tjType   query.run
 * @tjBlock  access
 * @tjUsage  uiRunQueryInBuilder(queryName)
 */
export const uiRunQueryInBuilder = (queryName) => {
  cy.intercept("POST", "/api/data-queries/*/versions/*/run/*").as("builderQueryRun");
  openQueriesPanel();
  cy.get(dsFolder.listQuery(queryName)).click();
  cy.get(dsFolder.queryRunButton).click();
  return cy.wait("@builderQueryRun").its("response.body");
};

/**
 * Re-run the query from the builder until the restriction refuses it, then yield that run's body.
 * A restriction the admin has just re-applied can reach a Cypress-speed run one run late.
 *
 * @tjType platform.dataSourceFolders.queryRun
 * @tjBlock dataSourceFolders
 * @tjUsage uiRunQueryInBuilderUntilBlocked("folderquery").then(verifyQueryRunBlocked)
 * @tjDom query-run-button, list-query-<name>
 */
export const uiRunQueryInBuilderUntilBlocked = (queryName, tries = 5) => {
  const attempt = (left) =>
    uiRunQueryInBuilder(queryName).then((body) => {
      const blocked = body.data?.responseObject?.responseBody === QUERY_RUN_BLOCKED_MESSAGE;
      return blocked || left <= 1 ? cy.wrap(body, { log: false }) : attempt(left - 1);
    });
  return attempt(tries);
};

/**
 * Select a query, then delete it from its row menu. With the selected query gone, the right Query tab shows the
 * data source landing picker, which an app opened with no query selected never shows.
 *
 * @tjType platform.dataSourceFolders.queryPanel
 * @tjBlock dataSourceFolders
 * @tjUsage uiDeleteSelectedQuery("seedquery")
 * @tjDom list-query-<name> → query-handler-menu-<name> → query-card-delete-button → entity-delete-confirm
 */
export const uiDeleteSelectedQuery = (queryName) => {
  openQueriesPanel();
  cy.get(dsFolder.listQuery(queryName)).click();
  cy.get(dsFolder.queryRunButton).should("be.visible");
  cy.get(dataSourceSelector.queryHandlerMenu(queryName)).click();
  cy.get(commonQuerySelectors.queryActionButton("delete")).click();
  cy.get('[data-cy="entity-delete-title"]').should("have.text", `Delete "${queryName}"?`);
  cy.get(commonSelectors.entityDeleteConfirm).click();
  cy.get(dsFolder.listQuery(queryName)).should("not.exist");
};

let releasedAppVisits = 0;

/**
 * @tjType   releasedAppAndCaptureQueryRun.visit
 * @tjBlock  access
 * @tjUsage  visitReleasedAppAndCaptureQueryRun(appName)
 */
export const visitReleasedAppAndCaptureQueryRun = (slug) => {
  const alias = `releasedQueryRun${(releasedAppVisits += 1)}`;
  cy.intercept("POST", "/api/data-queries/*/run").as(alias);
  cy.visit(`/applications/${slug}`);
  return cy.wait(`@${alias}`).its("response.body");
};

/**
 * @tjType   groupGranularAccess.open
 * @tjBlock  shared
 * @tjUsage  openGroupGranularAccess(groupName)
 */
export const openGroupGranularAccess = (groupName) => {
  const groupTitle = (name) => `[data-cy="${cyParamName(name)}-title"]`;
  uiWatchGranularPermissions();
  cy.visit(`/${Cypress.env("workspaceSlug")}/workspace-settings/groups`);
  // The page auto-selects Admin once it loads; a click that lands before that is overridden, so wait for Admin's header, click, then wait for the clicked group's header.
  cy.get(groupTitle("Admin"), { timeout: 30000 }).should("be.visible");
  cy.get(groupsSelector.groupLink(groupName)).realHover({ position: "left" });
  cy.get(groupsSelector.groupLink(groupName)).click("left");
  cy.get(groupTitle(groupName)).should("be.visible");
  uiOpenGranularAccessTab({ waitForUsers: !ROLE_GROUPS.includes(groupName) });
};

/**
 * @tjBlock  access
 * @tjUsage  uiWatchGranularPermissions()
 */
export const uiWatchGranularPermissions = () => {
  cy.intercept("GET", "**/v2/group-permissions/*/granular-permissions").as("granularPermissions");
  cy.intercept("GET", "**/users/addable-users*").as("addableUsers");
};

const ROLE_GROUPS = ["Admin", "Builder", "End-user"];

/**
 * @tjType   granularAccessTab.open
 * @tjBlock  access
 * @tjUsage  uiOpenGranularAccessTab()
 */
export const uiOpenGranularAccessTab = ({ waitForUsers = true } = {}) => {
  cy.get(groupsSelector.granularLink).click();
  cy.wait("@granularPermissions");
  if (waitForUsers) cy.wait("@addableUsers");
};

/**
 * @tjType   addDataSourceFolderGrant.open
 * @tjBlock  access
 * @tjUsage  uiOpenAddDataSourceFolderGrant()
 */
export const uiOpenAddDataSourceFolderGrant = () => {
  cy.get(groupsSelector.addPermissionButton).click();
  cy.get(dsFolderPerm.addDataSourceFolderButton).click();
};

/**
 * @tjType   editDataSourceFolderGrant.open
 * @tjBlock  access
 * @tjUsage  uiOpenEditDataSourceFolderGrant()
 */
export const uiOpenEditDataSourceFolderGrant = () => {
  cy.get(dsFolderPerm.granularAccessRow).trigger("mouseover").realHover();
  cy.get(dsFolderPerm.editGranularAccess).click({ force: true });
};

/**
 * @tjType   grantFolders.select
 * @tjBlock  shared
 * @tjUsage  uiSelectGrantFolders([folderName])
 */
export const uiSelectGrantFolders = (folderNames = []) => {
  cy.get(dsFolderPerm.sharedModalCustomRadio).check();
  cy.get(dsFolderPerm.sharedModalResourcesContainer).find('[class*="-control"]').click();
  folderNames.forEach((name) => cy.contains(dsFolderPerm.sharedModalResourceOption, name).click());
  cy.get(dsFolderPerm.sharedModalPermissionNameInput).click();
};

/**
 * @tjType   userToGroup.add
 * @tjBlock  shared
 * @tjUsage  uiAddUserToGroup(outsider)
 */
export const uiAddUserToGroup = (email) => {
  cy.get(groupsSelector.usersLink).click();
  cy.clearAndType(groupsSelector.multiSelectSearchInput, email);
  cy.contains(".select-search__row", email).find('[type="checkbox"]').check({ force: true });
  cy.contains("button", "Add users").should("be.enabled").click();
};
