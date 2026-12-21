import { commonSelectors } from 'Selectors/common';
import { groupsSelector } from 'Selectors/platform/manageGroups';
import { versionModalSelector } from 'Selectors/platform/eeCommon';
import { versionSwitcherSelectors } from 'Selectors/platform/version';
import { workflowSelector } from 'Selectors/platform/workflows';
import {
  chooseRowAction,
  createDashboardFolder,
  dashboardRow,
  deleteDashboardFolder,
  expandDashboardFolder,
  itemsDashboardSelector,
  openFolderPicker,
  pickDashboardFolder,
  removeItemFromFolder,
  rowMenuLabels,
  selectDashboardRow,
} from 'Support/utils/platform/itemsDashboard';
import { commonText } from 'Texts/common';

export const RESOURCES = {
  app: {
    key: 'app',
    folderType: 'front-end',
    granularType: 'folder',
    itemGrantType: 'app',
    listPath: '',
    coarse: { create: 'folderCreate', delete: 'folderDelete' },
    coarseCreateCheck: groupsSelector.foldersCreateCheck,
    labels: { editFolder: 'Edit folder', editItems: 'Edit apps', viewItems: 'View apps' },
    allFoldersText: 'All app folders',
  },
  workflow: {
    key: 'workflow',
    folderType: 'workflow',
    granularType: 'workflow_folder',
    itemGrantType: 'workflow',
    listPath: '/workflows',
    coarse: { create: 'workflowFolderCreate', delete: 'workflowFolderDelete' },
    coarseCreateCheck: groupsSelector.workflowFolderCreateCheck,
    labels: { editFolder: 'Edit folder', editItems: 'Edit workflows', viewItems: 'Execute workflows' },
    allFoldersText: 'All workflow folders',
  },
  module: {
    key: 'module',
    folderType: 'module',
    granularType: 'module_folder',
    itemGrantType: 'module',
    listPath: '/modules',
    coarse: { create: 'moduleFolderCreate', delete: 'moduleFolderDelete' },
    coarseCreateCheck: groupsSelector.moduleFolderCreateCheck,
    labels: { editFolder: 'Edit folder', editItems: 'Edit modules', viewItems: 'Build with modules' },
    allFoldersText: 'All module folders',
  },
};

export const TIERS = {
  editFolder: { canEditFolder: true, canEditApps: false, canViewApps: false },
  editItems: { canEditFolder: false, canEditApps: true, canViewApps: false },
  viewItems: { canEditFolder: false, canEditApps: false, canViewApps: true },
};

/**
 * @tjBlock  shared
 * @tjUsage  phase('admin: create, rename and delete')
 */
export const phase = (title) => cy.log(`**— ${title} —**`);

// apiLogin() without a workspace id lands in the admin's default workspace, so every admin switch pins the test workspace.
/**
 * @tjType   asAdmin.login
 * @tjBlock  shared
 * @tjUsage  loginAsAdmin()
 */
export const loginAsAdmin = () => cy.then(() => cy.apiLogin(undefined, undefined, Cypress.env('workspaceId')));

/**
 * @tjType   as.login
 * @tjBlock  shared
 * @tjUsage  loginAs(userEmail)
 */
export const loginAs = (email) => cy.apiLogin(email, 'password');

/**
 * @tjType   folder.create
 * @tjBlock  shared
 * @tjUsage  apiCreateFolder(R, folderName)
 */
export const apiCreateFolder = (resource, folderName) => {
  if (resource.key === 'workflow') return cy.apiCreateWorkflowFolder(folderName);
  if (resource.key === 'module') return cy.apiCreateModuleFolder(folderName);
  return cy.apiCreateAppFolder(folderName);
};

export const apiGetFolderId = (resource, folderName) => {
  if (resource.key === 'workflow') return cy.apiGetWorkflowFolderId(folderName);
  if (resource.key === 'module') return cy.apiGetModuleFolderId(folderName);
  return cy.apiGetAppFolderId(folderName);
};

/**
 * @tjType   item.create
 * @tjBlock  shared
 * @tjUsage  apiCreateItem(R, name)
 */
export const apiCreateItem = (resource, itemName) => {
  if (resource.key === 'workflow') return cy.apiCreateWorkflow(itemName).then(() => Cypress.env('workflowId'));
  if (resource.key === 'module') return cy.apiCreateModule(itemName).then((module) => module.id);
  return cy.apiCreateApp(itemName).then(() => Cypress.env('appId'));
};

/**
 * @tjType   itemToFolder.add
 * @tjBlock  shared
 * @tjUsage  apiAddItemToFolder(R, id, folder.id)
 */
export const apiAddItemToFolder = (resource, itemId, folderId) => {
  if (resource.key === 'workflow') return cy.apiAddWorkflowToFolder(itemId, folderId);
  if (resource.key === 'module') return cy.apiAddModuleToFolder(itemId, folderId);
  return cy.apiAddAppToFolder(folderId, itemId);
};

/**
 * @tjType   item.remove
 * @tjBlock  shared
 * @tjUsage  apiRemoveItemFromFolder(R, ids.removed, folder.id)
 */
export const apiRemoveItemFromFolder = (resource, itemId, folderId) => {
  if (resource.key === 'workflow') return cy.apiRemoveWorkflowFromFolder(itemId, folderId);
  if (resource.key === 'module') return cy.apiRemoveModuleFromFolder(itemId, folderId);
  return cy.apiRemoveAppFromFolder(itemId, folderId);
};

/**
 * @tjType   folderTier.grant
 * @tjBlock  shared
 * @tjUsage  apiGrantFolderTier(R, groupName, `${groupName} perm`, TIERS.editFolder, [folder.id])
 */
export const apiGrantFolderTier = (resource, groupName, name, tier, folderIds, isAll = false) =>
  cy.apiCreateGranularPermission(groupName, name, resource.granularType, tier, folderIds, isAll);

// "Create draft version" only renders once a saved version exists.
/**
 * @tjType   v1.publish
 * @tjBlock  shared
 * @tjUsage  apiPublishV1(ctx.insideId)
 */
export const apiPublishV1 = (itemId) =>
  cy.apiGetEditingVersionId(itemId).then((versionId) => {
    Cypress.env('appId', itemId);
    Cypress.env('editingVersionId', versionId);
    cy.apiPublishDraftVersion('v1');
  });

/**
 * @tjType   v1.release
 * @tjBlock  shared
 * @tjUsage  apiReleaseV1(appId, appName)
 */
export const apiReleaseV1 = (appId, appName) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({ method: 'GET', url: `${Cypress.env('server_host')}/api/apps/${appId}`, headers })
      .then(({ body }) => {
        Cypress.env('appId', appId);
        Cypress.env('editingVersionId', body.editing_version.id);
        Cypress.env('environmentId', body.editorEnvironment.id);
      })
      .then(() => {
        cy.apiPublishDraftVersion('v1');
        cy.apiPromoteAppVersion(Cypress.env('environmentId'), appId);
        cy.then(() => cy.apiPromoteAppVersion(Cypress.env('stagingEnvId'), appId));
        cy.apiReleaseApp(appName);
      })
  );

/**
 * @tjType   itemIds.get
 * @tjBlock  shared
 * @tjUsage  apiGetItemIdsInFolder(folder.id, R.folderType)
 */
export const apiGetItemIdsInFolder = (folderId, folderType = RESOURCES.app.folderType) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: 'GET',
        url: `${Cypress.env('server_host')}/api/apps?page=1&folder=${folderId}&searchKey=&type=${folderType}`,
        headers,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        return (response.body.apps || []).map((app) => app.id);
      })
  );

/**
 * @tjType   granularPermissions.get
 * @tjBlock  shared
 * @tjUsage  apiGetGranularPermissions(groupId)
 */
export const apiGetGranularPermissions = (groupId) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: 'GET',
        url: `${Cypress.env('server_host')}/api/v2/group-permissions/${groupId}/granular-permissions`,
        headers,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        return response.body;
      })
  );

// The list is ready once the dashboard's own request has answered and no skeleton (empty) row is left.
const openDashboard = (resource) => {
  cy.intercept({ method: 'GET', pathname: '/api/v2/apps', query: { type: resource.folderType } }).as('dashboardItems');
  cy.visit(`/${Cypress.env('workspaceSlug')}${resource.listPath}`);
  cy.wait('@dashboardItems', { timeout: 50000 }).its('response.statusCode').should('eq', 200);
  cy.get(commonSelectors.pageSectionHeader, { timeout: 50000 }).should('be.visible');
  cy.get('main').should(($main) => {
    const rows = [...$main.find('[role="row"]')];
    expect(rows.every((row) => row.innerText.trim().length > 0), 'no skeleton rows left').to.equal(true);
  });
};

/**
 * @tjType   list.open
 * @tjBlock  shared
 * @tjUsage  openList(R)
 */
export const openList = (resource) => openDashboard(resource);

/**
 * @tjType   appsDashboard.open
 * @tjBlock  access
 * @tjUsage  openAppsDashboard()
 */
export const openAppsDashboard = () => openList(RESOURCES.app);

export const openWorkflowsList = () => openList(RESOURCES.workflow);

// A folder opens in place: its row expands and its items list under it.
/**
 * @tjType   folder.open
 * @tjBlock  shared
 * @tjUsage  openFolder(folderName)
 */
export const openFolder = (folderName) => expandDashboardFolder(folderName);

// The root list is the "all" view, with every folder collapsed again.
/**
 * @tjType   all.open
 * @tjBlock  shared
 * @tjUsage  openAll(R)
 */
export const openAll = (resource) => openList(resource);

/**
 * @tjType   allApps.open
 * @tjBlock  access
 * @tjUsage  openAllApps()
 */
export const openAllApps = () => openAll(RESOURCES.app);

/**
 * @tjType   folderEmpty.expect
 * @tjBlock  shared
 * @tjUsage  expectFolderEmpty(folderName)
 */
export const expectFolderEmpty = (folderName) =>
  cy
    .get(`[role="rowgroup"][aria-label="Apps in ${folderName}"]`)
    .should('be.visible')
    .invoke('text')
    .should('match', /^No (apps|modules|workflows) in this folder$/);

/**
 * @tjType   folderListed.expect
 * @tjBlock  shared
 * @tjUsage  expectFolderListed(ctx.folderName, false)
 */
export const expectFolderListed = (folderName, listed = true) =>
  cy.get(commonSelectors.folderListcard(folderName)).should(listed ? 'exist' : 'not.exist');

// Pinning is open to every viewer, so a folder the user cannot manage may still have a menu, without Rename or Delete.
/**
 * @tjType   folderNotManageable.expect
 * @tjBlock  shared
 * @tjUsage  expectFolderNotManageable(folderName)
 */
export const expectFolderNotManageable = (folderName) => {
  expectFolderListed(folderName);
  dashboardRow(folderName).then(($row) => {
    if (!$row.find(itemsDashboardSelector.rowMenuButton(folderName)).length) return;
    rowMenuLabels(folderName).should('not.include.members', ['Rename folder']).and('not.include.members', ['Delete folder']);
    cy.get('body').type('{esc}');
    cy.get('[role="menu"]').should('not.exist');
  });
};

/**
 * @tjType   folderMenuOptions.expect
 * @tjBlock  shared
 * @tjUsage  expectFolderMenuOptions(folderName, { rename: true, remove: false })
 */
export const expectFolderMenuOptions = (folderName, { rename, remove }) => {
  rowMenuLabels(folderName).then((labels) => {
    expect(labels.includes('Rename folder'), 'Rename folder offered').to.equal(rename);
    expect(labels.includes('Delete folder'), 'Delete folder offered').to.equal(remove);
  });
  cy.get('body').type('{esc}');
  cy.get('[role="menu"]').should('not.exist');
};

/**
 * @tjType   folder.create
 * @tjBlock  shared
 * @tjUsage  uiCreateFolder(folderName)
 */
export const uiCreateFolder = (folderName) => {
  createDashboardFolder(folderName);
  cy.verifyToastMessage(commonSelectors.toastMessage, commonText.folderCreatedToast);
};

/**
 * @tjType   folder.rename
 * @tjBlock  shared
 * @tjUsage  uiRenameFolder(folderName, renamed)
 */
export const uiRenameFolder = (folderName, newName) => {
  chooseRowAction(folderName, 'Rename folder');
  cy.clearAndType(commonSelectors.folderNameInput, newName);
  cy.get(itemsDashboardSelector.renameFolderButton).click();
  cy.verifyToastMessage(commonSelectors.toastMessage, 'Folder has been updated.');
  expectFolderListed(newName);
  expectFolderListed(folderName, false);
};

/**
 * @tjType   folder.delete
 * @tjBlock  shared
 * @tjUsage  uiDeleteFolder(folderName)
 */
export const uiDeleteFolder = (folderName) => {
  deleteDashboardFolder(folderName);
  cy.verifyToastMessage(commonSelectors.toastMessage, commonText.folderDeletedToast);
  expectFolderListed(folderName, false);
};

const expectFolderMoveToast = (pattern) => cy.contains(commonSelectors.toastMessage, pattern).should('be.visible');

/**
 * @tjType   addToFolder.open
 * @tjBlock  shared
 * @tjUsage  uiOpenAddToFolder(names[0])
 */
export const uiOpenAddToFolder = (itemName) => {
  chooseRowAction(itemName, 'Move to folder');
  cy.get(itemsDashboardSelector.folderPicker).should('be.visible');
};

/**
 * @tjType   folder.pick
 * @tjBlock  shared
 * @tjUsage  uiPickFolder(folderName)
 */
export const uiPickFolder = (folderName) => pickDashboardFolder(folderName);

/**
 * @tjType   folderOptions.expect
 * @tjBlock  shared
 * @tjUsage  uiExpectFolderOptions({ offered: ownFolder, hidden: otherFolder })
 */
export const uiExpectFolderOptions = ({ offered, hidden }) => {
  openFolderPicker();
  cy.contains(itemsDashboardSelector.folderOption, offered).should('be.visible');
  if (hidden) cy.contains(itemsDashboardSelector.folderOption, hidden).should('not.exist');
};

/**
 * @tjType   addToFolder.submit
 * @tjBlock  shared
 * @tjUsage  uiSubmitAddToFolder()
 */
export const uiSubmitAddToFolder = () => {
  cy.intercept('POST', '/api/folder-apps*').as('addToFolder');
  cy.get(itemsDashboardSelector.moveToFolderButton).should('be.enabled').click();
  cy.wait('@addToFolder').its('response.statusCode').should('be.oneOf', [200, 201]);
  expectFolderMoveToast(/^(App|Module|Workflow) added to folder successfully!$/);
  cy.get('[role="dialog"]').should('not.exist');
};

/**
 * @tjType   itemToFolder.add
 * @tjBlock  shared
 * @tjUsage  uiAddItemToFolder(looseName, renamed)
 */
export const uiAddItemToFolder = (itemName, folderName) => {
  uiOpenAddToFolder(itemName);
  uiPickFolder(folderName);
  uiSubmitAddToFolder();
};

// Must be called with the item's folder expanded.
/**
 * @tjType   item.remove
 * @tjBlock  shared
 * @tjUsage  uiRemoveItemFromFolder(looseName)
 */
export const uiRemoveItemFromFolder = (itemName) => {
  cy.intercept('PUT', '/api/folder-apps/*').as('removeFromFolder');
  removeItemFromFolder(itemName);
  cy.wait('@removeFromFolder').its('response.statusCode').should('eq', 200);
  expectFolderMoveToast(/^(App|Module|Workflow) removed from folder successfully!$/);
};

// Bulk moves start from the selection bar's Folder menu.
/**
 * @tjType   items.select
 * @tjBlock  shared
 * @tjUsage  uiSelectItems(names, "2 apps selected")
 */
export const uiSelectItems = (itemNames, selectedLabel) => {
  itemNames.forEach((itemName) => selectDashboardRow(itemName));
  cy.get(itemsDashboardSelector.selectionBar).should('contain.text', selectedLabel);
};

/**
 * @tjType   bulkMove.open
 * @tjBlock  shared
 * @tjUsage  uiOpenBulkMove()
 */
export const uiOpenBulkMove = () => {
  cy.get(itemsDashboardSelector.selectionBar).contains('button', 'Folder').click();
  cy.contains(itemsDashboardSelector.rowMenuItem, /^Move to folder$/).click();
  cy.get(itemsDashboardSelector.folderPicker).should('be.visible');
};

/**
 * @tjType   bulkMove.submit
 * @tjBlock  shared
 * @tjUsage  uiSubmitBulkMove(2, folderName)
 */
export const uiSubmitBulkMove = (count, folderName) => {
  cy.intercept('POST', '/api/v2/folder-apps/bulk-move*').as('bulkMove');
  cy.get(itemsDashboardSelector.bulkMoveButton).should('be.enabled').click();
  cy.wait('@bulkMove').its('response.statusCode').should('be.oneOf', [200, 201]);
  expectFolderMoveToast(new RegExp(`^${count} (apps|modules|workflows) moved to ${folderName}\\.$`));
  cy.get('[role="dialog"]').should('not.exist');
};

// The editor and the restricted redirect are both decided after a chain of boot calls, so each open waits on a readiness signal.
const EDITOR_BOOT_TIMEOUT = 120000;

const visitEditor = (workspaceSlug, resourceId, versionName) =>
  cy.visit(`/${workspaceSlug}/apps/${resourceId}${versionName ? `?version=${encodeURIComponent(versionName)}` : ""}`, {
    failOnStatusCode: false,
  });

// Parallel app and module-list fetches can return a 403 for the app, so the list waits.
/**
 * @tjBlock  access
 * @tjUsage  holdModuleListUntilAppLoads(Cypress.env('appId'))
 */
export const holdModuleListUntilAppLoads = (appId) => {
  let appAnswered;
  const appLoaded = new Promise((resolve) => (appAnswered = resolve));
  cy.intercept({ method: 'GET', pathname: `/api/apps/${appId}` }, (req) => {
    req.on('response', () => appAnswered());
  }).as('editorAppFetch');
  cy.intercept({ method: 'GET', pathname: '/api/apps', query: { type: 'module' } }, () => appLoaded);
};

// Apps and modules: the version switcher is empty until versions load.
/**
 * @tjType   appEditor.open
 * @tjBlock  shared
 * @tjUsage  openAppEditor(wsSlug, appId, versionName?)
 */
// Without versionName the editor opens the user's last-active version, not the newest one.
export const openAppEditor = (workspaceSlug, appId, versionName) => {
  holdModuleListUntilAppLoads(appId);
  visitEditor(workspaceSlug, appId, versionName);
  cy.wait('@editorAppFetch', { timeout: EDITOR_BOOT_TIMEOUT }).its('response.statusCode').should('eq', 200);
  cy.get(versionSwitcherSelectors.versionSwitcherButton, { timeout: EDITOR_BOOT_TIMEOUT })
    .should('be.visible')
    .and('not.have.text', '');
};

// Workflows have no version switcher; the canvas start node is the readiness signal.
/**
 * @tjType   workflowEditor.open
 * @tjBlock  shared
 * @tjUsage  openWorkflowEditor(wsSlug, id)
 */
export const openWorkflowEditor = (workspaceSlug, workflowId) => {
  visitEditor(workspaceSlug, workflowId);
  cy.get(workflowSelector.startNode, { timeout: EDITOR_BOOT_TIMEOUT }).should('be.visible');
};

export const openItemEditor = (resource, workspaceSlug, itemId) =>
  resource.key === 'workflow' ? openWorkflowEditor(workspaceSlug, itemId) : openAppEditor(workspaceSlug, itemId);

/**
 * @tjType   draftVersion.create
 * @tjBlock  shared
 * @tjUsage  uiCreateDraftVersion('v2-after-move')
 */
export const uiCreateDraftVersion = (versionName) => {
  cy.get(versionSwitcherSelectors.versionSwitcherButton).click();
  cy.get(commonSelectors.buttonSelector('create draft version')).click();
  cy.get(versionModalSelector.versionNameInput).type(versionName);
  cy.get(versionModalSelector.createDraftVersionModal.createButton).click();
  cy.get(versionSwitcherSelectors.versionSwitcherButton, { timeout: 30000 }).should('contain.text', versionName);
};

/**
 * @tjType   moduleEditor.open
 * @tjBlock  modules
 * @tjUsage  openModuleEditorExpectingReadOnly(wsSlug, id)
 */
export const openModuleEditorExpectingReadOnly = (workspaceSlug, moduleId) => {
  openAppEditor(workspaceSlug, moduleId);
  cy.contains('Module is locked. You do not have permissions to edit this module.', { timeout: 30000 }).should('be.visible');
};

/**
 * @tjType   editor.open
 * @tjBlock  shared
 * @tjUsage  openEditorExpectingRestricted(wsSlug, id)
 */
export const openEditorExpectingRestricted = (workspaceSlug, resourceId) => {
  visitEditor(workspaceSlug, resourceId);
  cy.url({ timeout: EDITOR_BOOT_TIMEOUT }).should('include', '/error/restricted');
};
