import { commonSelectors } from "Selectors/common";
import { gitSyncSelectors as GS } from "Selectors/platform/gitsync";

/**
 * @tjType   gitWorkspace.setup
 * @tjBlock  gitSync
 * @tjUsage  setupGitWorkspace("gs-roles")
 */
export const setupGitWorkspace = (prefix) => {
  const name = `${prefix}-${Date.now()}`;
  cy.apiLogin();
  return cy.apiCreateWorkspace(name, name).then((res) => {
    const workspaceId = res.body.organization_id;
    Cypress.env("workspaceId", workspaceId);
    Cypress.env("specWorkspaceId", workspaceId);
    Cypress.env("workspaceSlug", name);
    cy.apiLogin("dev@tooljet.io", "password", workspaceId);
    cy.gitSyncCheckAndConfigure();
  });
};

/**
 * @tjType   gitWorkspace.teardown
 * @tjBlock  gitSync
 * @tjUsage  teardownGitWorkspace([branchName])
 */
export const teardownGitWorkspace = (branches = []) => {
  cy.apiLogin();
  branches.filter(Boolean).forEach((branch) => cy.gitHubDeleteBranch(branch));
  cy.then(() => cy.apiArchiveWorkspace(Cypress.env("workspaceId")));
};

/**
 * @tjType   gitUser.login
 * @tjBlock  gitSync
 * @tjUsage  loginToGitWorkspace(email)
 */
export const loginToGitWorkspace = (email = "dev@tooljet.io") => {
  cy.apiLogout();
  cy.apiLogin(email, "password", Cypress.env("workspaceId"));
};

/**
 * @tjType   featureBranch.create
 * @tjBlock  gitSync
 * @tjUsage  createAndActivateBranch(branchName).then((branchId) => ...)
 */
export const createAndActivateBranch = (branchName) =>
  cy
    .gitSyncCreateBranchViaApi(branchName)
    .then(() => cy.gitSyncGetBranchId(branchName))
    .then((branchId) => cy.apiSwitchBranch(branchId).then(() => branchId));

/**
 * @tjType   defaultBranch.id
 * @tjBlock  gitSync
 * @tjUsage  defaultBranchId().then((id) => ...)
 */
export const defaultBranchId = () =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({ method: "GET", url: `${Cypress.env("server_host")}/api/workspace-branches`, headers })
      .then((res) => {
        const branches = Array.isArray(res.body) ? res.body : res.body?.branches || [];
        return branches.find((b) => b.is_default || b.isDefault)?.id;
      })
  );

/**
 * @tjType   gitRequest.send
 * @tjBlock  gitSync
 * @tjUsage  gitRequest("POST", "/api/workspace-branches/push", body)
 */
export const gitRequest = (method, path, body, branchId = null) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method,
      url: `${Cypress.env("server_host")}${path}`,
      headers: branchId ? { ...headers, "x-branch-id": branchId } : headers,
      body,
      failOnStatusCode: false,
    })
  );

/**
 * @tjType   appCommit.ui
 * @tjBlock  gitSync
 * @tjUsage  commitAppFromEditor("message")
 */
export const commitAppFromEditor = (message) => {
  cy.intercept("POST", "**/api/workspace-branches/push").as("wsPush");
  cy.intercept("POST", "**/api/app-git/gitpush/**").as("appPush");
  cy.get(GS.lifecycleCTABtn, { timeout: 30000 }).should("contain.text", "Commit").click();
  cy.get(GS.commitMessageInput).should("be.visible").type(message);
  cy.get(GS.modalCommitBtn).should("be.enabled").click();
  cy.get(GS.commitMessageInput, { timeout: 45000 }).should("not.exist");
};

/**
 * @tjType   dashboardPull.ui
 * @tjBlock  gitSync
 * @tjUsage  pullFromDashboard()
 */
export const pullFromDashboard = () => {
  cy.intercept("POST", "**/api/workspace-branches/pull").as("wsPull");
  cy.gitSyncGoToDashboard();
  cy.get(GS.wsGitPullBtn).click();
  cy.get(GS.modalTitle).should("be.visible");
  cy.get(GS.checkForUpdatesLabel).click();
  cy.get(GS.pullModalPullChangesBtn, { timeout: 30000 }).should("be.enabled").click();
  return cy.wait("@wsPull", { timeout: 60000 }).then(({ response }) => {
    expect(response.statusCode, "workspace pull").to.be.within(200, 201);
    cy.get(GS.modalTitle, { timeout: 45000 }).should("not.exist");
    return response;
  });
};

/**
 * @tjType   mergeToDefault.github
 * @tjBlock  gitSync
 * @tjUsage  mergeBranchToMaster(branchName, "title")
 */
export const mergeBranchToMaster = (branchName, title) =>
  cy
    .gitHubWaitForCommitsAhead(branchName, "master")
    .then(() => cy.gitHubCreatePR(branchName, title, "master"))
    .then((prNumber) => cy.gitHubMergePR(prNumber));

/**
 * @tjType   defaultBranch.switch
 * @tjBlock  gitSync
 * @tjUsage  switchToDefaultBranch()
 */
export const switchToDefaultBranch = () => defaultBranchId().then((id) => cy.apiSwitchBranch(id));

export const homeLoaded = () => cy.get(commonSelectors.homePageLogo, { timeout: 30000 }).should("be.visible");
