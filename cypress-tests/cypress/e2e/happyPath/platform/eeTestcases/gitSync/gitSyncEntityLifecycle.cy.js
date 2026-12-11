import { commonSelectors, cyParamName } from "Selectors/common";
import { commonText } from "Texts/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { viewAppCardOptions } from "Support/utils/common";
import { deleteDatasource } from "Support/utils/marketplace/datasources/dataSource";
import { renameModuleFromList, attemptDeleteModuleFromList, openModulesList } from "Support/utils/platform/modules";
import {
  setupGitWorkspace,
  teardownGitWorkspace,
  createAndActivateBranch,
  commitAppFromEditor,
  pullFromDashboard,
  mergeBranchToMaster,
  switchToDefaultBranch,
  gitRequest,
} from "Support/utils/platform/gitSyncSetup";

const data = {};

const shipToMaster = (branch, title) => {
  mergeBranchToMaster(branch, title);
  switchToDefaultBranch();
  return pullFromDashboard();
};

const repoPaths = (prefix) =>
  cy.gitHubListAppPaths("master").then((paths) => paths.filter((p) => p.startsWith(prefix)));

const listOnCurrentBranch = (type) =>
  gitRequest("GET", `/api/apps?page=1&folder=&searchKey=&type=${type}`).then(
    (res) => (res.body?.apps || []).map((app) => app.name)
  );

// First branch ships the entity to master; the second branch carries the change under test.
const seedOnMaster = (create) => {
  createAndActivateBranch(data.branch).then((branchId) => create(branchId));
  cy.apiGitSyncPush(`seed ${data.branch}`);
  shipToMaster(data.branch, `QA seed ${data.branch}`);
  createAndActivateBranch(data.changeBranch).then((branchId) => {
    data.changeBranchId = branchId;
  });
};

const commitFromDashboard = (message) => {
  cy.intercept("POST", "**/api/workspace-branches/push").as("dashboardPush");
  cy.gitSyncDashboardPush(message);
  cy.wait("@dashboardPush").its("response.statusCode").should("be.within", 200, 201);
};

describe("Git Sync - rename and delete through git", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.branch = `gs-life-${stamp}`;
    data.changeBranch = `gs-life-change-${stamp}`;
    data.name = `gs-life-${stamp}`;
    data.renamed = `gs-life-renamed-${stamp}`;
    setupGitWorkspace("gs-life");
  });

  afterEach(() => {
    teardownGitWorkspace([data.branch, data.changeBranch]);
  });

  it("should carry a data source rename to the default branch with only the new file [ATC-01]", () => {
    seedOnMaster(() => cy.apiCreateGlobalDataSource(data.name));

    cy.visit(`/${Cypress.env("workspaceSlug")}/data-sources`);
    cy.get(`[data-cy="${cyParamName(data.name)}-button"]`, { timeout: 30000 }).click();
    cy.get(dataSourceSelector.dsNameInputField).clear().type(data.renamed);
    cy.get(dataSourceSelector.buttonSave).click();
    cy.verifyToastMessage(commonSelectors.toastMessage, "Data Source Saved");
    commitFromDashboard(`rename data source ${data.renamed}`);

    shipToMaster(data.changeBranch, `QA rename ${data.renamed}`);
    repoPaths("data-sources/").then((paths) => {
      expect(paths.some((p) => p.includes(`/${data.renamed}/`)), "new data source folder").to.be.true;
      expect(paths.some((p) => p.includes(`/${data.name}/`)), "old data source folder").to.be.false;
    });
    cy.visit(`/${Cypress.env("workspaceSlug")}/data-sources`);
    cy.get(`[data-cy="${cyParamName(data.renamed)}-button"]`, { timeout: 30000 }).should("be.visible");
    cy.get(`[data-cy="${cyParamName(data.name)}-button"]`).should("not.exist");
  });

  it("should remove a deleted data source from the repository and the default branch [ATC-02]", () => {
    seedOnMaster(() => cy.apiCreateGlobalDataSource(data.name));

    cy.intercept("DELETE", "**/api/data-sources/*").as("deleteDataSource");
    cy.visit(`/${Cypress.env("workspaceSlug")}/data-sources`);
    deleteDatasource(data.name);
    cy.wait("@deleteDataSource").its("response.statusCode").should("eq", 200);
    commitFromDashboard(`delete data source ${data.name}`);

    shipToMaster(data.changeBranch, `QA delete ${data.name}`);
    repoPaths("data-sources/").then((paths) => {
      expect(paths.some((p) => p.includes(`/${data.name}/`)), "deleted data source folder").to.be.false;
    });
    cy.visit(`/${Cypress.env("workspaceSlug")}/data-sources`);
    cy.get(`[data-cy="${cyParamName(data.name)}-button"]`).should("not.exist");
  });

  it("should commit a workflow from the workflow editor under its own name [ATC-03]", () => {
    createAndActivateBranch(data.branch).then((branchId) =>
      gitRequest("POST", "/api/apps", { icon: "sentfast", name: data.name, type: "workflow", branchId }).then((res) => {
        expect(res.status).to.eq(201);
        data.workflowId = res.body.id;
      })
    );
    cy.then(() => cy.visit(`/${Cypress.env("workspaceSlug")}/workflows/${data.workflowId}`));
    commitAppFromEditor(`workflow ${data.name}`);
    cy.gitHubListAppPaths(data.branch).then((paths) => {
      expect(paths.some((p) => p.startsWith(`workflows/${data.name}/`)), "workflow folder in repo").to.be.true;
    });
  });

  it("should carry a workflow rename to the default branch [ATC-04]", () => {
    seedOnMaster((branchId) =>
      gitRequest("POST", "/api/apps", { icon: "sentfast", name: data.name, type: "workflow", branchId }).its("status").should("eq", 201)
    );

    cy.visit(`/${Cypress.env("workspaceSlug")}/workflows`);
    viewAppCardOptions(data.name);
    cy.get(commonSelectors.appCardOptions(commonText.renameApp)).click();
    cy.get(commonSelectors.appNameInput).type(`{selectAll}{backspace}${data.renamed}`);
    cy.get(commonSelectors.renameAppButton).should("be.enabled").click();
    commitFromDashboard(`rename workflow ${data.renamed}`);

    shipToMaster(data.changeBranch, `QA rename workflow ${data.renamed}`);
    listOnCurrentBranch("workflow").then((names) => {
      expect(names).to.include(data.renamed);
      expect(names).to.not.include(data.name);
    });
  });

  it("should remove a deleted workflow from the default branch [ATC-05]", () => {
    seedOnMaster((branchId) =>
      gitRequest("POST", "/api/apps", { icon: "sentfast", name: data.name, type: "workflow", branchId }).its("status").should("eq", 201)
    );

    cy.visit(`/${Cypress.env("workspaceSlug")}/workflows`);
    viewAppCardOptions(data.name);
    cy.get(commonSelectors.appCardOptions(commonText.deleteAppOption)).click();
    cy.get(commonSelectors.yesButton).click();
    commitFromDashboard(`delete workflow ${data.name}`);

    shipToMaster(data.changeBranch, `QA delete workflow ${data.name}`);
    listOnCurrentBranch("workflow").then((names) => expect(names).to.not.include(data.name));
  });

  it("should rename an app in the editor, commit it and see only the new name on the default branch [ATC-06]", () => {
    seedOnMaster((branchId) => cy.apiCreateAppOnBranch(data.name, branchId));

    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.name);
    cy.renameApp(data.renamed);
    commitAppFromEditor(`rename app ${data.renamed}`);

    shipToMaster(data.changeBranch, `QA rename app ${data.renamed}`);
    cy.gitHubAssertAppFolderExists("master", data.renamed);
    cy.gitHubAssertAppFolderGone("master", data.name);
    cy.contains('[data-cy$="-card"]', data.renamed, { timeout: 30000 }).should("be.visible");
  });

  it("should delete an app from the dashboard and drop it from the default branch [ATC-07]", () => {
    seedOnMaster((branchId) => cy.apiCreateAppOnBranch(data.name, branchId));

    cy.intercept("DELETE", "**/api/apps/*").as("deleteApp");
    cy.gitSyncGoToDashboard();
    viewAppCardOptions(data.name);
    cy.get(commonSelectors.appCardOptions(commonText.deleteAppOption)).click();
    cy.get(commonSelectors.yesButton).click();
    cy.wait("@deleteApp").its("response.statusCode").should("eq", 200);
    commitFromDashboard(`delete app ${data.name}`);

    shipToMaster(data.changeBranch, `QA delete app ${data.name}`);
    cy.gitHubAssertAppFolderGone("master", data.name);
    cy.contains('[data-cy$="-card"]', data.name).should("not.exist");
  });

  it("should rename a module from the modules list and carry it to the default branch [ATC-08]", () => {
    seedOnMaster((branchId) => cy.apiCreateModule(data.name, branchId));

    openModulesList();
    renameModuleFromList(data.name, data.renamed);
    commitFromDashboard(`rename module ${data.renamed}`);

    shipToMaster(data.changeBranch, `QA rename module ${data.renamed}`);
    repoPaths("modules/").then((paths) => {
      expect(paths.some((p) => p.startsWith(`modules/${data.renamed}/`)), "renamed module folder").to.be.true;
      expect(paths.some((p) => p.startsWith(`modules/${data.name}/`)), "old module folder").to.be.false;
    });
  });

  it("should delete a module from the modules list and drop it from the default branch [ATC-09]", () => {
    seedOnMaster((branchId) => cy.apiCreateModule(data.name, branchId));

    openModulesList();
    attemptDeleteModuleFromList(data.name);
    commitFromDashboard(`delete module ${data.name}`);

    shipToMaster(data.changeBranch, `QA delete module ${data.name}`);
    repoPaths("modules/").then((paths) => {
      expect(paths.some((p) => p.startsWith(`modules/${data.name}/`)), "deleted module folder").to.be.false;
    });
  });
});
