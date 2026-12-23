import { commonSelectors } from 'Selectors/common';
import { moduleSelectors } from 'Selectors/platform/modules';
import { apiAddUserToGroup, apiCreateGroup } from 'Support/utils/manageGroups';
import { createModuleViaAPI, openModulesList } from 'Support/utils/platform/modules';
import { chooseRowAction, rowMenuLabels } from 'Support/utils/platform/itemsDashboard';

describe('Modules — Coarse Permissions: Custom Group Delete Override & Ownership', () => {
  let testId, wsName, wsSlug;
  let workspaceId;

  beforeEach(() => {
    testId = Date.now();
    wsName = `modules-coarse-delete-${testId}`;
    wsSlug = wsName;
    cy.apiLogin();
    cy.apiCreateWorkspace(wsName, wsSlug).then((res) => {
      workspaceId = res.body.organization_id;
      Cypress.env('workspaceId', workspaceId);
      Cypress.env('workspaceSlug', wsSlug);
    });

    cy.apiUpdateGroupPermission('builder', { moduleDelete: false });
    cy.viewport(2000, 1900);
  });

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(workspaceId));
  });

  const deleteFromList = (moduleName) => {
    chooseRowAction(moduleName, 'Delete module');
    cy.get(moduleSelectors.deleteModuleSubmitButton).click();
    cy.get(commonSelectors.appCard(moduleName)).should('not.exist');
  };

  it("non-owner is blocked, ownership overrides it, and a custom group grant then unlocks deleting another user's module", () => {
    const adminModuleName = `Admin Owned Mod ${testId}`;
    const ownModuleName = `Own Mod ${testId}`;
    const groupName = `QA Module Delete Group ${testId}`;
    const userEmail = `qa-coarse-delete-${testId}@example.com`;

    // Admin creates a module the builder does not own.
    createModuleViaAPI(adminModuleName);
    cy.apiFullUserOnboarding('QA', userEmail, 'builder', 'password', wsName);

    cy.apiLogin(userEmail, 'password');

    openModulesList();
    rowMenuLabels(adminModuleName).should('not.include', 'Delete module');

    // Owner can always delete their own module regardless of moduleDelete.
    createModuleViaAPI(ownModuleName);
    openModulesList();
    deleteFromList(ownModuleName);

    cy.apiLogout();
    cy.apiLogin();

    // Grant delete access to the admin's module via a custom group — set up
    // entirely via API, no Manage Groups UI involved.
    apiCreateGroup(groupName).then((groupId) => {
      apiAddUserToGroup(groupId, userEmail);
    });
    cy.apiUpdateGroupPermission(groupName, { moduleDelete: true });

    cy.apiLogout();
    cy.apiLogin(userEmail, 'password');

    // Custom group with moduleDelete ON allows deleting another user's module.
    openModulesList();
    deleteFromList(adminModuleName);
  });
});
