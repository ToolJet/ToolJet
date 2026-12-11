import { gitSyncSelectors as GS } from "Selectors/platform/gitsync";
import {
  setupGitWorkspace,
  teardownGitWorkspace,
  createAndActivateBranch,
  gitRequest,
  commitAppFromEditor,
  pullFromDashboard,
  switchToDefaultBranch,
} from "Support/utils/platform/gitSyncSetup";

const data = {};
const configurePage = () => `/${Cypress.env("workspaceSlug")}/workspace-settings/configure-git`;
const gitlabInput = {
  projectId: 'input[placeholder="Enter GitLab project ID"]',
  token: 'input[placeholder="Enter GitLab project access token"]',
};
const planExpiredMessage = "Your plan has expired. Renew your plan or disable git sync to continue.";

const gitlabApi = (method, path, body) =>
  cy.request({
    method,
    url: `${Cypress.env("GITLAB_API_URL") || "https://gitlab.com/api/v4"}/projects/${Cypress.env("GITLAB_PROJECT_ID")}${path}`,
    headers: { "PRIVATE-TOKEN": Cypress.env("GITLAB_TOKEN") },
    body,
    failOnStatusCode: false,
  });

const openProviderModal = (cardName) => {
  cy.intercept("GET", "**/api/git-sync/**").as("gitSyncInit");
  cy.visit(configurePage());
  cy.wait("@gitSyncInit");
  cy.get(`[data-cy="${cardName}-git-card"]`, { timeout: 30000 }).click();
  cy.get('[data-cy="modal-component"]', { timeout: 30000 }).should("be.visible");
};

const fillGitLabForm = (token) => {
  cy.get(GS.repoUrlInput).clear().type(Cypress.env("GITLAB_REPO_URL"));
  cy.get(GS.branchInput).clear().type(Cypress.env("GITLAB_BRANCH") || "main");
  cy.get(gitlabInput.projectId).clear().type(Cypress.env("GITLAB_PROJECT_ID"));
  cy.get(gitlabInput.token).clear().type(token, { log: false, delay: 0 });
};

const createWorkspace = (prefix) => {
  const name = `${prefix}-${Date.now()}`;
  cy.apiLogin();
  return cy.apiCreateWorkspace(name, name).then((res) => {
    Cypress.env("workspaceId", res.body.organization_id);
    Cypress.env("workspaceSlug", name);
    cy.apiLogin("dev@tooljet.io", "password", res.body.organization_id);
  });
};

describe("Git Sync - GitLab provider", () => {
  before(function () {
    if (!Cypress.env("GITLAB_PROJECT_ID") || !Cypress.env("GITLAB_TOKEN") || !Cypress.env("GITLAB_REPO_URL")) this.skip();
  });

  beforeEach(() => {
    data.branch = `gs-gitlab-${Date.now()}`;
    data.appName = `gs-gitlab-app-${Date.now()}`;
    createWorkspace("gs-gitlab");
  });

  afterEach(() => {
    gitlabApi("DELETE", `/repository/branches/${data.branch}`);
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(Cypress.env("workspaceId")));
  });

  it("should reject a wrong token, then save the right one without returning the key [ATC-01]", () => {
    cy.intercept("POST", "**/api/git-sync/test-connection").as("testConnection");
    cy.intercept("POST", "**/api/git-sync/configs").as("saveConfig");
    openProviderModal("gitlab");

    fillGitLabForm("glpat-wrong-token-value");
    cy.contains("button", GS.testConnectionBtn).click();
    cy.wait("@testConnection").its("response.statusCode").should("be.gte", 400);
    cy.contains("button", GS.saveConfigBtn).should("be.disabled");

    cy.get(gitlabInput.token).clear().type(Cypress.env("GITLAB_TOKEN"), { log: false, delay: 0 });
    cy.contains("button", GS.testConnectionBtn).click();
    cy.wait("@testConnection").its("response.statusCode").should("be.within", 200, 201);
    cy.contains("button", GS.saveConfigBtn).should("not.be.disabled").click();
    cy.wait("@saveConfig").its("response.statusCode").should("eq", 201);
    cy.get('[data-cy="gitlab-toggle"]').should("be.checked");

    cy.then(() =>
      gitRequest("GET", `/api/git-sync/${Cypress.env("workspaceId")}?gitType=gitlab`).then((response) => {
        expect(response.status).to.eq(200);
        expect(JSON.stringify(response.body)).to.not.include(Cypress.env("GITLAB_TOKEN"));
      })
    );
  });

  it("should commit an app from the builder and pull it on the default branch [ATC-02]", () => {
    openProviderModal("gitlab");
    fillGitLabForm(Cypress.env("GITLAB_TOKEN"));
    cy.contains("button", GS.testConnectionBtn).click();
    cy.contains("button", GS.saveConfigBtn, { timeout: 15000 }).should("not.be.disabled").click();
    cy.get('[data-cy="gitlab-toggle"]').should("be.checked");

    createAndActivateBranch(data.branch).then((branchId) => cy.apiCreateAppOnBranch(data.appName, branchId));
    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    commitAppFromEditor(`gitlab commit ${data.appName}`);

    gitlabApi("POST", "/merge_requests", {
      source_branch: data.branch,
      target_branch: Cypress.env("GITLAB_BRANCH") || "main",
      title: `QA ${data.appName}`,
    }).then((mr) => {
      expect(mr.status).to.eq(201);
      gitlabApi("PUT", `/merge_requests/${mr.body.iid}/merge`).its("status").should("eq", 200);
    });

    switchToDefaultBranch();
    pullFromDashboard();
    cy.contains('[data-cy$="-card"]', data.appName, { timeout: 30000 }).should("be.visible");
  });
});

describe("Git Sync - licence gating and turning off", () => {
  beforeEach(() => {
    data.branch = `gs-lic-${Date.now()}`;
    data.appName = `gs-lic-app-${Date.now()}`;
    setupGitWorkspace("gs-licence");
  });

  afterEach(() => {
    cy.apiUpdateLicense("valid");
    teardownGitWorkspace([data.branch]);
  });

  it("should not offer branch creation and refuse the create request without multi-branch in the licence [ATC-01]", function () {
    if (!Cypress.env("license_keys")?.gitSyncNoBranching) this.skip();
    cy.apiUpdateLicense("gitSyncNoBranching");
    cy.gitSyncGoToDashboard();
    cy.get("body").then(($body) => {
      if ($body.find(GS.wsBranchHeader).length) {
        cy.get(GS.wsBranchHeader).click();
        cy.get(GS.wsCreateBranchBtn).should("not.exist");
      }
    });
    gitRequest("POST", "/api/workspace-branches", { name: data.branch }).its("status").should("be.oneOf", [403, 451]);
  });

  it("should lock the editor and refuse edits when the licence expires with git sync on [ATC-02]", () => {
    createAndActivateBranch(data.branch).then((branchId) => {
      data.branchId = branchId;
      cy.apiCreateAppOnBranch(data.appName, branchId).then((app) => {
        data.appId = app.id;
      });
    });
    cy.apiUpdateLicense("expired");

    cy.gitSyncGoToDashboard();
    cy.gitSyncOpenAppInBuilder(data.appName);
    cy.contains(planExpiredMessage, { timeout: 30000 }).should("be.visible");
    cy.then(() =>
      gitRequest("PUT", `/api/apps/${data.appId}`, { app: { name: `${data.appName}-renamed` } }, data.branchId).then(
        (response) => {
          expect(response.status).to.eq(403);
          expect(response.body.message).to.eq("Your plan has expired. Turn off git sync to continue.");
        }
      )
    );
  });

  it("should turn git sync off from the configure page and keep apps editable [ATC-03]", () => {
    createAndActivateBranch(data.branch).then((branchId) => {
      cy.apiCreateAppOnBranch(data.appName, branchId).then((app) => {
        data.appId = app.id;
      });
    });
    cy.intercept("PUT", "**/api/git-sync/status/*").as("gitStatus");
    cy.intercept("GET", "**/api/git-sync/**").as("gitSyncInit");
    cy.visit(configurePage());
    cy.wait("@gitSyncInit");
    cy.get('[data-cy="github-toggle"]', { timeout: 30000 }).should("be.checked").click({ force: true });
    cy.get("body").then(($body) => {
      const confirm = $body.find('[data-cy="yes-button"]');
      if (confirm.length) cy.wrap(confirm).click();
    });
    cy.wait("@gitStatus").its("response.statusCode").should("be.within", 200, 201);
    cy.get('[data-cy="github-toggle"]').should("not.be.checked");

    cy.visit(`/${Cypress.env("workspaceSlug")}`);
    cy.contains('[data-cy$="-card"]', data.appName, { timeout: 30000 }).should("be.visible");
    cy.get(GS.wsBranchHeader).should("not.exist");
    cy.get(GS.masterLockBanner).should("not.exist");
    cy.then(() =>
      gitRequest("PUT", `/api/apps/${data.appId}`, { app: { name: `${data.appName}-edited` } })
        .its("status")
        .should("eq", 200)
    );
  });
});
