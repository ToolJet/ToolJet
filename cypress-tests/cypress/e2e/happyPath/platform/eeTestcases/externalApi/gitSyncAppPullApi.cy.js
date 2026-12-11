import {
  setupGitWorkspace,
  createAndActivateBranch,
  mergeBranchToMaster,
} from "Support/utils/platform/gitSyncSetup";

const data = {};

const extRequest = (method, path, body) =>
  cy.request({
    method,
    url: `${Cypress.env("server_host")}/api/ext${path}`,
    headers: { Authorization: Cypress.env("AUTH_TOKEN"), "Content-Type": "application/json" },
    body,
    failOnStatusCode: false,
    timeout: 120000,
  });

const useWorkspace = (workspaceId) => {
  Cypress.env("workspaceId", workspaceId);
  cy.apiLogin("dev@tooljet.io", "password", workspaceId);
};

describe("External API - create an app from git and pull", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.branch = `gs-ext-${stamp}`;
    data.secondBranch = `gs-ext-two-${stamp}`;
    data.appName = `gs-ext-app-${stamp}`;
    data.pageName = `ext-page-${stamp}`;

    setupGitWorkspace("gs-ext-source");
    cy.then(() => {
      data.sourceWorkspaceId = Cypress.env("workspaceId");
    });
    createAndActivateBranch(data.branch).then((branchId) =>
      cy.apiCreateAppOnBranch(data.appName, branchId).then((app) => {
        data.sourceAppId = app.id;
      })
    );
    cy.apiGitSyncPush(`ext source ${data.appName}`);
    mergeBranchToMaster(data.branch, `QA ext ${data.appName}`);

    setupGitWorkspace("gs-ext-target");
    cy.then(() => {
      data.targetWorkspaceId = Cypress.env("workspaceId");
    });
  });

  afterEach(() => {
    cy.apiLogin();
    [data.branch, data.secondBranch].forEach((branch) => cy.gitHubDeleteBranch(branch));
    cy.then(() => {
      cy.apiArchiveWorkspace(data.sourceWorkspaceId);
      cy.apiArchiveWorkspace(data.targetWorkspaceId);
    });
  });

  it("should create an app from the repository and pull a later commit into it [ATC-01]", () => {
    cy.then(() =>
      extRequest("POST", "/apps?createMode=git", {
        organizationId: data.targetWorkspaceId,
        gitAppName: data.appName,
        gitBranchName: "master",
      }).then((response) => {
        expect(response.status).to.eq(201);
        data.targetAppId = response.body.id || response.body.app?.id;
        expect(data.targetAppId, "created app id").to.be.a("string");
      })
    );
    cy.then(() =>
      cy
        .task("dbConnection", {
          dbconfig: Cypress.env("app_db"),
          sql: `SELECT count(*)::int AS n FROM apps WHERE name='${data.appName}' AND organization_id='${data.targetWorkspaceId}';`,
        })
        .its("rows.0.n")
        .should("eq", 1)
    );

    cy.then(() => useWorkspace(data.sourceWorkspaceId));
    createAndActivateBranch(data.secondBranch).then((branchId) =>
      cy.apiGetEditingVersionId(data.sourceAppId, branchId).then((versionId) => {
        cy.apiCreatePage(data.sourceAppId, versionId, data.pageName, crypto.randomUUID());
        cy.apiEditorPush(data.sourceAppId, versionId, `ext page ${data.pageName}`, data.secondBranch, data.appName);
      })
    );
    mergeBranchToMaster(data.secondBranch, `QA ext page ${data.pageName}`);

    cy.then(() => useWorkspace(data.targetWorkspaceId));
    cy.then(() =>
      extRequest("PUT", `/apps/${data.targetAppId}?createMode=git&branchName=master`).its("status").should("eq", 200)
    );
    cy.then(() =>
      cy.apiGetAppDefinition(data.targetAppId).then((definition) => {
        expect(JSON.stringify(definition.pages || definition)).to.include(data.pageName);
      })
    );
  });

  it("should refuse a create from git with a bad token [ATC-02]", () => {
    cy.then(() =>
      cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/ext/apps?createMode=git`,
          headers: { Authorization: "Basic invalid-token", "Content-Type": "application/json" },
          body: { organizationId: data.targetWorkspaceId, gitAppName: data.appName, gitBranchName: "master" },
          failOnStatusCode: false,
        })
        .its("status")
        .should("eq", 403)
    );
  });
});
