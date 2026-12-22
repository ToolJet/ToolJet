import { commonSelectors, cyParamName } from 'Selectors/common';
import { dashboardSelector } from 'Selectors/platform/dashboard';
import { groupsSelector } from 'Selectors/platform/manageGroups';
import { versionModalSelector } from 'Selectors/platform/eeCommon';
import { versionSwitcherSelectors } from 'Selectors/platform/version';
import { workflowSelector } from 'Selectors/platform/workflows';
import { viewFolderCardOptions } from 'Support/utils/common';
import { commonText } from 'Texts/common';
import { dashboardText } from 'Texts/platform/dashboard';

export const RESOURCES = {
  app: {
    key: 'app',
    folderType: 'front-end',
    granularType: 'folder',
    itemGrantType: 'app',
    listPath: '',
    allLink: dashboardSelector.allApplicationsLink,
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
    allLink: workflowSelector.allWorkflowsLink,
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
    allLink: dashboardSelector.allModulesLink,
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

// The folder section renders for every viewer, so it is the readiness signal once the folder list has loaded.
const openDashboard = (path) => {
  cy.intercept('GET', '/api/folder-apps*').as('dashboardFolders');
  cy.visit(`/${Cypress.env('workspaceSlug')}${path}`);
  cy.wait('@dashboardFolders', { timeout: 50000 });
  cy.get(dashboardSelector.folderLabel, { timeout: 50000 }).should('be.visible');
};

/**
 * @tjType   list.open
 * @tjBlock  shared
 * @tjUsage  openList(R)
 */
export const openList = (resource) => openDashboard(resource.listPath);

/**
 * @tjType   appsDashboard.open
 * @tjBlock  access
 * @tjUsage  openAppsDashboard()
 */
export const openAppsDashboard = () => openList(RESOURCES.app);

export const openWorkflowsList = () => openList(RESOURCES.workflow);

/**
 * @tjType   folder.open
 * @tjBlock  shared
 * @tjUsage  openFolder(folderName)
 */
export const openFolder = (folderName) => {
  cy.intercept('GET', '/api/apps*').as('folderContents');
  cy.get(dashboardSelector.folderName(folderName)).click();
  cy.wait('@folderContents');
};

/**
 * @tjType   all.open
 * @tjBlock  shared
 * @tjUsage  openAll(R)
 */
export const openAll = (resource) => {
  cy.intercept('GET', '/api/apps*').as('allItems');
  cy.get(resource.allLink).click({ force: true });
  cy.wait('@allItems');
};

/**
 * @tjType   allApps.open
 * @tjBlock  access
 * @tjUsage  openAllApps()
 */
export const openAllApps = () => openAll(RESOURCES.app);

/**
 * @tjType   folderListed.expect
 * @tjBlock  shared
 * @tjUsage  expectFolderListed(ctx.folderName, false)
 */
export const expectFolderListed = (folderName, listed = true) =>
  cy.get(commonSelectors.folderListcard(folderName)).should(listed ? 'exist' : 'not.exist');

// Asserts the folder is listed and has no menu, so it can never pass vacuously.
/**
 * @tjType   folderMenuAbsent.expect
 * @tjBlock  shared
 * @tjUsage  expectFolderMenuAbsent(ctx.folderName)
 */
export const expectFolderMenuAbsent = (folderName) => {
  expectFolderListed(folderName);
  cy.get(commonSelectors.folderCardOptions(folderName)).should('not.exist');
};

/**
 * @tjType   folderMenuOptions.expect
 * @tjBlock  shared
 * @tjUsage  expectFolderMenuOptions(folderName, { rename: true, remove: false })
 */
export const expectFolderMenuOptions = (folderName, { rename, remove }) => {
  viewFolderCardOptions(folderName);
  cy.get(commonSelectors.editFolderOption(folderName)).should(rename ? 'exist' : 'not.exist');
  cy.get(commonSelectors.deleteFolderOption(folderName)).should(remove ? 'exist' : 'not.exist');
  cy.get('body').type('{esc}');
};

/**
 * @tjType   folder.create
 * @tjBlock  shared
 * @tjUsage  uiCreateFolder(folderName)
 */
export const uiCreateFolder = (folderName) => {
  cy.intercept('POST', '/api/folders').as('createFolder');
  cy.get(commonSelectors.createNewFolderButton).click();
  cy.clearAndType(commonSelectors.folderNameInput, folderName);
  cy.get(commonSelectors.createFolderButton).click();
  cy.wait('@createFolder');
  cy.verifyToastMessage(commonSelectors.toastMessage, commonText.folderCreatedToast);
  expectFolderListed(folderName);
};

/**
 * @tjType   folder.rename
 * @tjBlock  shared
 * @tjUsage  uiRenameFolder(folderName, renamed)
 */
export const uiRenameFolder = (folderName, newName) => {
  viewFolderCardOptions(folderName);
  cy.get(commonSelectors.editFolderOption(folderName)).click();
  cy.clearAndType(commonSelectors.folderNameInput, newName);
  cy.get(commonSelectors.buttonSelector('update folder')).click();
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
  cy.intercept('DELETE', '/api/folders/*').as('folderDeleted');
  viewFolderCardOptions(folderName);
  cy.get(commonSelectors.deleteFolderOption(folderName)).click();
  cy.get(commonSelectors.yesButton).click();
  cy.wait('@folderDeleted');
  cy.verifyToastMessage(commonSelectors.toastMessage, commonText.folderDeletedToast);
  expectFolderListed(folderName, false);
};

/**
 * @tjBlock  shared
 * @tjUsage  stubCardIntersection()
 */
export const stubCardIntersection = () => {
  cy.on('window:before:load', (win) => {
    win.IntersectionObserver = class {
      constructor(callback) {
        this.callback = callback;
      }
      observe(target) {
        this.callback([{ isIntersecting: true, intersectionRatio: 1, target }], this);
      }
      unobserve() {}
      disconnect() {}
    };
  });
};

const openItemCardMenu = (itemName) => {
  const open = (attempts) => {
    cy.contains('.homepage-app-card', itemName, { timeout: 20000 }).within(() => {
      cy.get(`[data-cy="${cyParamName(itemName)}-card"]`).trigger('mouseover');
      cy.get('[data-cy="app-card-menu-icon"]').click({ force: true });
    });
    cy.get('body').then(($body) => {
      if (!$body.find('[data-cy$="-card-option"]').length && attempts > 0) {
        cy.wait(300);
        open(attempts - 1);
      }
    });
  };

  cy.waitForElement('[data-cy="icon-home"]', 10000);
  open(5);
};

/**
 * @tjType   addToFolder.open
 * @tjBlock  shared
 * @tjUsage  uiOpenAddToFolder(names[0])
 */
export const uiOpenAddToFolder = (itemName) => {
  openItemCardMenu(itemName);
  cy.get(commonSelectors.appCardOptions(commonText.addToFolderOption)).click();
  cy.get(commonSelectors.modalComponent).should('be.visible');
};

/**
 * @tjType   folder.pick
 * @tjBlock  shared
 * @tjUsage  uiPickFolder(folderName)
 */
export const uiPickFolder = (folderName) => {
  cy.get(dashboardSelector.selectFolder).click();
  cy.get(commonSelectors.folderList).contains(folderName).click();
};

/**
 * @tjType   addToFolder.submit
 * @tjBlock  shared
 * @tjUsage  uiSubmitAddToFolder(folderName)
 */
export const uiSubmitAddToFolder = (folderName) => {
  cy.intercept('POST', '/api/folder-apps*').as('addToFolder');
  cy.get(dashboardSelector.addToFolderButton).click();
  cy.wait('@addToFolder');
  cy.verifyToastMessage(commonSelectors.toastMessage, dashboardText.bulkMoveSuccessToast(folderName), false);
};

/**
 * @tjType   itemToFolder.add
 * @tjBlock  shared
 * @tjUsage  uiAddItemToFolder(looseName, renamed)
 */
export const uiAddItemToFolder = (itemName, folderName) => {
  uiOpenAddToFolder(itemName);
  uiPickFolder(folderName);
  uiSubmitAddToFolder(folderName);
};

// Must be called from inside the folder the item sits in.
/**
 * @tjType   item.remove
 * @tjBlock  shared
 * @tjUsage  uiRemoveItemFromFolder(looseName)
 */
export const uiRemoveItemFromFolder = (itemName) => {
  cy.intercept('PUT', '/api/folder-apps/*').as('removeFromFolder');
  openItemCardMenu(itemName);
  cy.get(commonSelectors.appCardOptions('Remove from folder')).click();
  cy.get(commonSelectors.yesButton).click();
  cy.wait('@removeFromFolder');
  cy.verifyToastMessage(commonSelectors.toastMessage, 'Application removed from folder successfully!');
};

// The apps multi-select is shared by every resource and stays open after a pick, so clicking it again closes it.
/**
 * @tjType   itemsPicker.toggle
 * @tjBlock  shared
 * @tjUsage  toggleItemsPicker()
 */
export const toggleItemsPicker = () => cy.get(dashboardSelector.bulkMoveAppsSelect).click();

/**
 * @tjType   item.pick
 * @tjBlock  shared
 * @tjUsage  pickItem(names[1])
 */
export const pickItem = (itemName) => cy.contains(dashboardSelector.bulkMoveAppOption, itemName).click();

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
