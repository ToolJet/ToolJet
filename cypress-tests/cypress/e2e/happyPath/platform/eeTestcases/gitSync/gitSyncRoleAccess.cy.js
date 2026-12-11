import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { gitSyncSelectors as GS } from "Selectors/platform/gitsync";
import {
  setupGitWorkspace,
  teardownGitWorkspace,
  loginToGitWorkspace,
  createAndActivateBranch,
  defaultBranchId,
  gitRequest,
  commitAppFromEditor,
  pullFromDashboard,
} from "Support/utils/platform/gitSyncSetup";

const data = {};

describe("Git Sync - git actions by role", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.builderEmail = `gs-builder-${stamp}@example.com`;
    data.endUserEmail = `gs-enduser-${stamp}@example.com`;
    data.branch = `gs-role-${stamp}`;
    data.appName = `gs-role-app-${stamp}`;
    setupGitWorkspace("gs-roles");
    cy.then(() => {
      const slug = Cypress.env("workspaceSlug");
      cy.apiFullUserOnboarding(fake.firstName, data.builderEmail, "builder", "password", slug);
      cy.apiLogin("dev@tooljet.io", "password", Cypress.env("workspaceId"));
      cy.apiFullUserOnboarding(fake.firstName, data.endUserEmail, "end-user", "password", slug);
      cy.apiLogin("dev@tooljet.io", "password", Cypress.env("workspaceId"));
    });
  });

  afterEach(() => {
    teardownGitWorkspace([data.branch]);
  });

  it("should let a builder with edit rights create a branch, commit the app and pull from the UI [ATC-01]", () => {
    loginToGitWorkspace(data.builderEmail);
    cy.intercept("POST", "**/api/workspace-branches").as("createBranch");
    cy.gitSyncGoToDashboard();
    cy.gitSyncCreateBranchViaUI(data.branch);
    cy.wait("@createBranch").its("response.statusCode").should("eq", 201);

    cy.gitSyncGetBranchId(data.branch).then((branchId) => {
      cy.apiCreateAppOnBranch(data.appName, branchId);
    });
    cy.reload();
    cy.gitSyncOpenAppInBuilder(data.appName);
    commitAppFromEditor(`builder commit ${data.appName}`);
    cy.get("@appPush.all").then((appPushes) => {
      const alias = appPushes.length ? "@appPush" : "@wsPush";
      cy.wait(alias).its("response.statusCode").should("be.within", 200, 201);
    });
    cy.gitHubAssertAppMeta(data.branch, data.appName);

    pullFromDashboard();
  });

  it("should hide git controls from an end user and refuse branch create, delete, push and pull [ATC-02]", () => {
    createAndActivateBranch(data.branch).then((branchId) => {
      data.branchId = branchId;
    });

    loginToGitWorkspace(data.endUserEmail);
    cy.visit(`/${Cypress.env("workspaceSlug")}`);
    cy.get(commonSelectors.homePageLogo, { timeout: 30000 }).should("be.visible");
    cy.get(GS.wsBranchHeader).should("not.exist");
    cy.get(GS.wsGitPullBtn).should("not.exist");
    cy.get(GS.wsGitCommitBtn).should("not.exist");

    const refused = (label, request) =>
      request.its("status").should((status) => expect(status, label).to.eq(403));
    refused("create branch", gitRequest("POST", "/api/workspace-branches", { name: `${data.branch}-eu` }));
    cy.then(() => refused("delete branch", gitRequest("DELETE", `/api/workspace-branches/${data.branchId}`)));
    cy.then(() =>
      refused("push", gitRequest("POST", "/api/workspace-branches/push", { commitMessage: "eu", branchId: data.branchId }))
    );
    defaultBranchId().then((id) => refused("pull", gitRequest("POST", "/api/workspace-branches/pull", { branchId: id })));
  });

  it("should not offer Commit to a builder without edit rights on the app and refuse the push [ATC-03]", () => {
    createAndActivateBranch(data.branch).then((branchId) => {
      data.branchId = branchId;
      cy.apiCreateAppOnBranch(data.appName, branchId).then((app) => {
        data.appId = app.id;
        cy.apiGetEditingVersionId(app.id, branchId).then((versionId) => {
          data.versionId = versionId;
        });
      });
    });
    cy.apiUpdateEnvironmentPermission("builder", { actions: { canEdit: false, canView: true } });

    loginToGitWorkspace(data.builderEmail);
    cy.then(() => cy.apiSwitchBranch(data.branchId));
    cy.visit(`/${Cypress.env("workspaceSlug")}`);
    cy.contains('[data-cy$="-card"]', data.appName, { timeout: 30000 }).should("be.visible").trigger("mouseover");
    cy.contains('[data-cy$="-card"]', data.appName).within(() => {
      cy.contains("a", "Edit").should("not.exist");
    });

    cy.then(() =>
      gitRequest("POST", `/api/app-git/gitpush/${data.appId}/${data.versionId}`, {
        gitAppName: data.appName,
        versionId: data.versionId,
        lastCommitMessage: "no edit rights",
        gitVersionName: "v1",
      })
        .its("status")
        .should("eq", 403)
    );
  });
});
