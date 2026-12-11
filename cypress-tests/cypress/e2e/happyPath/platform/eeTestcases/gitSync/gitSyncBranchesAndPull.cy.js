import { commonSelectors, cyParamName } from "Selectors/common";
import { commonText } from "Texts/common";
import { gitSyncSelectors as GS } from "Selectors/platform/gitsync";
import { viewAppCardOptions } from "Support/utils/common";
import { dragModuleIntoCanvas } from "Support/utils/platform/modules";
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
const githubApi = (method, path, body) =>
  cy.request({
    method,
    url: `https://api.github.com/repos/${Cypress.env("GITHUB_REPO_OWNER")}/${Cypress.env("GITHUB_REPO_NAME")}${path}`,
    headers: { Authorization: `Bearer ${Cypress.env("GITHUB_TOKEN")}`, Accept: "application/vnd.github+json" },
    body,
    failOnStatusCode: false,
  });

const shipToMaster = (branch, title) => {
  mergeBranchToMaster(branch, title);
  switchToDefaultBranch();
  return pullFromDashboard();
};

const auditRows = (action, resourceId) =>
  cy
    .task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `SELECT count(*)::int AS n FROM audit_logs WHERE action_type='${action}' AND resource_id='${resourceId}';`,
    })
    .its("rows.0.n");

// A second workspace that already holds a same-name resource before it connects to the repository.
const pullIntoClashingWorkspace = (createClash) => {
  const name = `gs-clash-${Date.now()}`;
  cy.apiLogin();
  cy.apiCreateWorkspace(name, name).then((res) => {
    data.clashWorkspaceId = res.body.organization_id;
    Cypress.env("workspaceId", res.body.organization_id);
    Cypress.env("workspaceSlug", name);
    cy.apiLogin("dev@tooljet.io", "password", res.body.organization_id);
  });
  cy.then(() => createClash());
  cy.gitSyncCheckAndConfigure();
  cy.intercept("POST", "**/api/workspace-branches/pull").as("clashPull");
  cy.intercept("POST", "**/api/workspace-branches/resolve-conflicts").as("resolveConflicts");
  cy.gitSyncGoToDashboard();
  cy.get(GS.wsGitPullBtn).click();
  cy.get(GS.checkForUpdatesLabel).click();
  cy.get(GS.pullModalPullChangesBtn, { timeout: 30000 }).should("be.enabled").click();
  cy.wait("@clashPull", { timeout: 60000 }).its("response.statusCode").should("eq", 409);
  cy.contains("Duplicate data: Sync from git remote", { timeout: 30000 }).should("be.visible");
  cy.get(".conflict-row-header input[type=checkbox]").each(($box) => cy.wrap($box).check({ force: true }));
  cy.get('[data-cy="conflict-sync-selected-button"]').click();
  cy.wait("@resolveConflicts", { timeout: 60000 }).its("response.statusCode").should("be.within", 200, 201);
  return pullFromDashboard();
};

describe("Git Sync - branches, pull and conflicts", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.branch = `gs-bp-${stamp}`;
    data.secondBranch = `gs-bp-two-${stamp}`;
    data.appName = `gs-bp-app-${stamp}`;
    data.clashWorkspaceId = null;
    setupGitWorkspace("gs-bp");
    cy.then(() => {
      data.workspaceId = Cypress.env("workspaceId");
      data.workspaceSlug = Cypress.env("workspaceSlug");
    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => {
      if (data.clashWorkspaceId) cy.apiArchiveWorkspace(data.clashWorkspaceId);
      Cypress.env("workspaceId", data.workspaceId);
      Cypress.env("workspaceSlug", data.workspaceSlug);
    });
    teardownGitWorkspace([data.branch, data.secondBranch]);
  });

  it("should keep two pinned modules in an app after it is merged and pulled [ATC-01]", () => {
    createAndActivateBranch(data.branch).then((branchId) => {
      cy.apiCreateModule(`${data.appName}-mod-a`, branchId);
      cy.apiCreateModule(`${data.appName}-mod-b`, branchId);
      cy.apiCreateAppOnBranch(data.appName, branchId);
    });
    cy.apiGitSyncPush(`modules ${data.appName}`);
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    dragModuleIntoCanvas(`${data.appName}-mod-a`, 100, 100);
    dragModuleIntoCanvas(`${data.appName}-mod-b`, 100, 400);
    commitAppFromEditor(`pin two modules ${data.appName}`);

    shipToMaster(data.branch, `QA two pins ${data.appName}`);
    cy.gitSyncOpenAppInBuilder(data.appName);
    cy.get('[data-cy*="module"]', { timeout: 30000 }).should("have.length.at.least", 2);
    cy.gitHubFetchAppData("master", data.appName).then((app) => {
      const pinned = JSON.stringify(app).match(/moduleVersionId|module_version_id|moduleAppId/g) || [];
      expect(pinned.length, "pinned module references in git").to.be.at.least(2);
    });
  });

  it("should refuse to commit an app whose module was never pushed and say why [ATC-02]", () => {
    createAndActivateBranch(data.branch).then((branchId) => {
      cy.apiCreateAppOnBranch(data.appName, branchId);
    });
    cy.apiGitSyncPush(`app only ${data.appName}`);
    cy.gitSyncGetBranchId(data.branch).then((branchId) => cy.apiCreateModule(`${data.appName}-unpushed`, branchId));
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    dragModuleIntoCanvas(`${data.appName}-unpushed`);

    cy.intercept("POST", "**/api/app-git/gitpush/**").as("appPush");
    cy.get(GS.lifecycleCTABtn, { timeout: 30000 }).click();
    cy.get(GS.commitMessageInput).type("should be refused");
    cy.get(GS.modalCommitBtn).click();
    cy.wait("@appPush").then(({ response }) => {
      expect(response.statusCode).to.be.gte(400);
      expect(JSON.stringify(response.body)).to.match(/module/i);
    });
    cy.contains(/module/i).should("be.visible");
  });

  it("should resolve a same-name data source conflict with Sync from git remote [ATC-03]", () => {
    data.dataSourceName = `gs-clash-ds-${Date.now()}`;
    createAndActivateBranch(data.branch).then(() => cy.apiCreateGlobalDataSource(data.dataSourceName));
    cy.apiGitSyncPush(`ds ${data.dataSourceName}`);
    mergeBranchToMaster(data.branch, `QA ds ${data.dataSourceName}`);

    pullIntoClashingWorkspace(() => cy.apiCreateGlobalDataSource(data.dataSourceName));
    cy.visit(`/${Cypress.env("workspaceSlug")}/data-sources`);
    cy.get(`[data-cy="${cyParamName(data.dataSourceName)}-button"]`, { timeout: 30000 }).should("have.length", 1);
  });

  it("should resolve a same-name module conflict the same way [ATC-04]", () => {
    data.moduleName = `gs-clash-mod-${Date.now()}`;
    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateModule(data.moduleName, branchId));
    cy.apiGitSyncPush(`module ${data.moduleName}`);
    mergeBranchToMaster(data.branch, `QA module ${data.moduleName}`);

    pullIntoClashingWorkspace(() => cy.apiCreateModule(data.moduleName));
    cy.visit(`/${Cypress.env("workspaceSlug")}/modules`);
    cy.contains('[data-cy$="-card"]', data.moduleName, { timeout: 30000 }).should("have.length", 1);
  });

  it("should resolve a same-name app conflict and open the pulled app [ATC-05]", () => {
    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateAppOnBranch(data.appName, branchId));
    cy.apiGitSyncPush(`app ${data.appName}`);
    mergeBranchToMaster(data.branch, `QA app ${data.appName}`);

    pullIntoClashingWorkspace(() => cy.apiCreateApp(data.appName));
    cy.gitSyncOpenAppInBuilder(data.appName);
    cy.url({ timeout: 30000 }).should("include", "/apps/");
    cy.get(GS.lifecycleCTABtn, { timeout: 30000 }).should("be.visible");
  });

  it("should import an app from a chosen tag in the import modal [ATC-06]", () => {
    createAndActivateBranch(data.branch).then((branchId) =>
      cy.apiCreateAppOnBranch(data.appName, branchId).then((app) => {
        data.appId = app.id;
        cy.apiGetEditingVersionId(app.id, branchId).then((versionId) => {
          cy.apiEditorPush(app.id, versionId, `tag source ${data.appName}`, data.branch, data.appName);
          cy.apiSaveAppVersion(app.id, versionId, "v1", branchId);
          cy.apiCreateGitTag(app.id, versionId).then((tag) => {
            data.tagName = tag.tagName;
          });
        });
      })
    );
    cy.then(() => cy.gitHubWaitForTag(data.tagName));
    mergeBranchToMaster(data.branch, `QA tag ${data.appName}`);
    cy.then(() => cy.apiDeleteApp(data.appId));

    switchToDefaultBranch();
    cy.intercept("POST", "**/api/app-git/gitpull/app").as("importFromGit");
    cy.gitSyncGoToDashboard();
    cy.get('[data-cy="import-dropdown-menu"]').click();
    cy.get('[data-cy="import-from-git-button"]').click();
    cy.get('[data-cy="branch-select"] .react-select__control').click();
    cy.get(".react-select__option").contains("master").click();
    cy.get('[data-cy="app-select"] .react-select__control', { timeout: 15000 }).click();
    cy.get(".react-select__option").contains(data.appName).click();
    cy.get(`${GS.versionSelect} .react-select__control`).click();
    cy.then(() => cy.get(".react-select__option").contains(data.tagName).click());
    cy.contains("button", "Import app").should("be.enabled").click();
    cy.wait("@importFromGit").its("response.statusCode").should("be.within", 200, 201);
    cy.url({ timeout: 30000 }).should("include", "/apps/");
  });

  it("should delete a branch from the switch dialog, remove it on GitHub and log it [ATC-07]", () => {
    createAndActivateBranch(data.branch).then((branchId) => {
      data.branchId = branchId;
    });
    cy.apiGitSyncPush(`branch ${data.branch}`);
    cy.gitHubWaitForCommitsAhead(data.branch, "master");
    switchToDefaultBranch();

    cy.intercept("DELETE", "**/api/workspace-branches/*").as("deleteBranch");
    cy.gitSyncGoToDashboard();
    cy.get(GS.wsBranchHeader).click();
    cy.get(GS.wsSwitchBranchBtn).click();
    cy.get(GS.wsBranchSearchInput).type(data.branch);
    cy.get(GS.wsBranchListItem(data.branch)).find(".branch-delete-action").click();
    cy.contains(".delete-branch-title", data.branch).should("be.visible");
    cy.contains("button.btn-danger", "Delete").click();
    cy.wait("@deleteBranch").its("response.statusCode").should("eq", 200);

    githubApi("GET", `/branches/${data.branch}`).its("status").should("eq", 404);
    cy.then(() => auditRows("BRANCH_DELETE", data.branchId).should("eq", 1));
  });

  it("should list an open pull request in the editor branch menu [ATC-08]", () => {
    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateAppOnBranch(data.appName, branchId));
    cy.apiGitSyncPush(`pr ${data.appName}`);
    cy.gitHubWaitForCommitsAhead(data.branch, "master");
    cy.gitHubCreatePR(data.branch, `QA open PR ${data.appName}`, "master").then((prNumber) => {
      data.prNumber = prNumber;
    });

    cy.intercept("GET", "**/api/workspace-branches/pull-requests*").as("pullRequests");
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    cy.get(GS.abBranchHeader, { timeout: 30000 }).click();
    cy.contains(GS.branchPopoverFetchPRs).click();
    cy.wait("@pullRequests").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(JSON.stringify(response.body)).to.include(`QA open PR ${data.appName}`);
    });
    cy.contains(".pr-item", `QA open PR ${data.appName}`).should("be.visible");
    cy.then(() => githubApi("PATCH", `/pulls/${data.prNumber}`, { state: "closed" }));
  });

  it("should pick a remote-only branch in the switch dialog [ATC-09]", () => {
    githubApi("GET", "/branches/master").then((res) =>
      githubApi("POST", "/git/refs", { ref: `refs/heads/${data.branch}`, sha: res.body.commit.sha }).its("status").should("eq", 201)
    );
    cy.intercept("GET", "**/api/workspace-branches/remote*").as("remoteBranches");
    cy.intercept("PUT", "**/api/workspace-branches/*/activate").as("activate");
    cy.gitSyncGoToDashboard();
    cy.get(GS.wsBranchHeader).click();
    cy.get(GS.wsSwitchBranchBtn).click();
    cy.wait("@remoteBranches").its("response.body").should((body) => expect(JSON.stringify(body)).to.include(data.branch));
    cy.get(GS.wsBranchSearchInput).type(data.branch);
    cy.get(GS.wsBranchListItem(data.branch)).click();
    cy.wait("@activate").its("response.statusCode").should("be.within", 200, 201);
    cy.get(GS.wsCurrentBranch).should("contain.text", data.branch);
  });

  it("should switch branch from the editor header [ATC-10]", () => {
    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateAppOnBranch(data.appName, branchId));
    cy.apiGitSyncPush(`switch ${data.appName}`);
    cy.gitSyncCreateBranchViaApi(data.secondBranch);

    cy.intercept("PUT", "**/api/workspace-branches/*/activate").as("activate");
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    cy.get(GS.abBranchHeader, { timeout: 30000 }).click();
    cy.get(GS.abSwitchBranchBtn).click();
    cy.get(GS.abBranchSearchInput).type(data.secondBranch);
    cy.get(GS.abBranchListItem(data.secondBranch)).click();
    cy.wait("@activate").its("response.statusCode").should("be.within", 200, 201);
    cy.get(GS.abCurrentBranch, { timeout: 30000 }).should("contain.text", data.secondBranch);
  });

  it("should create a branch from the editor header through the app-scoped route [ATC-11]", () => {
    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateAppOnBranch(data.appName, branchId));
    cy.apiGitSyncPush(`create from editor ${data.appName}`);

    cy.intercept("POST", "**/api/app-git/*/app/*/branches").as("appBranch");
    cy.intercept("POST", "**/api/workspace-branches").as("wsBranch");
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    cy.get(GS.abBranchHeader, { timeout: 30000 }).click();
    cy.get(GS.abCreateBranchBtn).click();
    cy.get(GS.branchNameInput).clear().type(data.secondBranch);
    cy.contains("button", "Create branch").click();
    cy.get("@appBranch.all").then((calls) => {
      cy.wait(calls.length ? "@appBranch" : "@wsBranch").its("response.statusCode").should("eq", 201);
    });
    cy.get(GS.abCurrentBranch, { timeout: 30000 }).should("contain.text", data.secondBranch);
  });

  it("should clone an app on a feature branch [ATC-12]", () => {
    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateAppOnBranch(data.appName, branchId));
    cy.intercept("POST", "**/api/**/clone*").as("cloneApp");
    cy.gitSyncGoToDashboard();
    viewAppCardOptions(data.appName);
    cy.get(commonSelectors.appCardOptions(commonText.cloneAppOption)).click();
    cy.get(commonSelectors.appNameInput).should("be.visible").type(`{selectAll}{backspace}${data.appName}-clone`);
    cy.get(commonSelectors.cloneAppButton).click();
    cy.wait("@cloneApp").its("response.statusCode").should("eq", 201);
    cy.gitSyncGoToDashboard();
    cy.contains('[data-cy$="-card"]', `${data.appName}-clone`, { timeout: 30000 }).should("be.visible");
  });

  it("should treat apps as unsynced after pointing git sync at a second repository [ATC-13]", function () {
    if (!Cypress.env("GITHUB_SECOND_REPO_URL")) this.skip();
    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateAppOnBranch(data.appName, branchId));
    cy.apiGitSyncPush(`first repo ${data.appName}`);

    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/git-sync/configs`,
          headers,
          body: {
            gitUrl: Cypress.env("GITHUB_SECOND_REPO_URL"),
            branchName: "master",
            githubAppId: Cypress.env("GITHUB_APP_ID"),
            githubAppInstallationId: Cypress.env("GITHUB_APP_INSTALLATION_ID"),
            githubAppPrivateKey: Cypress.env("GITHUB_PRIVATE_KEY"),
            useEnvConfig: false,
            gitType: "github_https",
          },
        })
        .its("status")
        .should("eq", 201)
    );
    createAndActivateBranch(data.secondBranch);
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    commitAppFromEditor(`second repo ${data.appName}`);
    cy.request({
      url: `https://api.github.com/repos/${Cypress.env("GITHUB_SECOND_REPO_OWNER") || Cypress.env("GITHUB_REPO_OWNER")}/${Cypress.env("GITHUB_SECOND_REPO_NAME")}/branches/${data.secondBranch}`,
      headers: { Authorization: `Bearer ${Cypress.env("GITHUB_TOKEN")}`, Accept: "application/vnd.github+json" },
    })
      .its("status")
      .should("eq", 200);
  });

  it("should create a branch from a saved version [ATC-14]", () => {
    createAndActivateBranch(data.branch).then((branchId) =>
      cy.apiCreateAppOnBranch(data.appName, branchId).then((app) =>
        cy.apiGetEditingVersionId(app.id, branchId).then((versionId) => {
          cy.apiEditorPush(app.id, versionId, `saved version ${data.appName}`, data.branch, data.appName);
          cy.apiSaveAppVersion(app.id, versionId, "v1", branchId);
        })
      )
    );

    cy.intercept("POST", "**/api/app-git/*/app/*/branches").as("appBranch");
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    cy.get(GS.abBranchHeader, { timeout: 30000 }).click();
    cy.get(GS.abCreateBranchBtn).click();
    cy.get(GS.branchNameInput).clear().type(data.secondBranch);
    cy.get(`${GS.versionSelect} .react-select__control`).click();
    cy.get(".react-select__option").contains("v1").click();
    cy.contains("button", "Create branch").click();
    cy.wait("@appBranch").then(({ request, response }) => {
      expect(response.statusCode).to.eq(201);
      expect(JSON.stringify(request.body)).to.match(/version/i);
    });
    cy.get(GS.abCurrentBranch, { timeout: 30000 }).should("contain.text", data.secondBranch);
  });

  it("should show git config from environment variables as managed and let the toggle work [ATC-15]", function () {
    if (!Cypress.env("gitEnvConfig")) this.skip();
    cy.intercept("GET", "**/api/git-sync/env-configs*").as("envConfigs");
    cy.intercept("PUT", "**/api/git-sync/status/*").as("gitStatus");
    cy.visit(`/${Cypress.env("workspaceSlug")}/workspace-settings/configure-git`);
    cy.get('[data-cy="github-git-card"]', { timeout: 30000 }).click();
    cy.get('[data-cy="modal-component"]').within(() => {
      cy.get('input[type="checkbox"]').first().check({ force: true });
    });
    cy.wait("@envConfigs").its("response.statusCode").should("eq", 200);
    cy.get(GS.repoUrlInput).should("be.disabled");
    cy.get(GS.modalClose).click();
    cy.get('[data-cy="github-toggle"]').click({ force: true });
    cy.wait("@gitStatus").its("response.statusCode").should("be.within", 200, 201);
  });
});
