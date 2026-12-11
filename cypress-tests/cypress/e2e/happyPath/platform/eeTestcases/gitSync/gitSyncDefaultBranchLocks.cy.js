import { commonSelectors } from "Selectors/common";
import { commonText } from "Texts/common";
import { gitSyncSelectors as GS } from "Selectors/platform/gitsync";
import { viewAppCardOptions } from "Support/utils/common";
import {
  setupGitWorkspace,
  teardownGitWorkspace,
  createAndActivateBranch,
  defaultBranchId,
  switchToDefaultBranch,
  gitRequest,
} from "Support/utils/platform/gitSyncSetup";

const data = {};
const aiSidebarButton = '[data-cy="left-sidebar-tooljetai-button"]';
const aiBlockedOverlay = "#ai-chat-container .tw-cursor-not-allowed";

const openEditorOn = (appName) => {
  cy.gitSyncGoToDashboard();
  cy.gitSyncOpenAppInBuilder(appName);
};

describe("Git Sync - locked default branch", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.branch = `gs-lock-${stamp}`;
    data.appName = `gs-lock-app-${stamp}`;
    setupGitWorkspace("gs-lock");
    createAndActivateBranch(data.branch).then((branchId) => {
      data.branchId = branchId;
      cy.apiCreateAppOnBranch(data.appName, branchId).then((app) => {
        data.appId = app.id;
      });
    });
    cy.apiGitSyncPush(`seed ${Date.now()}`);
  });

  afterEach(() => {
    teardownGitWorkspace([data.branch]);
  });

  it("should block the AI chat on the default branch and open it on a feature branch [ATC-01]", function () {
    if (!Cypress.env("aiEnabled")) this.skip();
    openEditorOn(data.appName);
    cy.get(aiSidebarButton).click();
    cy.get("#ai-chat-container").should("be.visible");
    cy.get(aiBlockedOverlay).should("not.exist");

    switchToDefaultBranch();
    cy.visit(`/${Cypress.env("workspaceSlug")}/apps/${data.appId}`);
    cy.get(aiSidebarButton, { timeout: 30000 }).click();
    cy.get(aiBlockedOverlay).should("exist");
  });

  it("should refuse an app from a template on the default branch [ATC-02]", () => {
    switchToDefaultBranch();
    defaultBranchId().then((id) =>
      gitRequest("POST", "/api/library_apps", { identifier: "major-incident-management", appName: `gs-tpl-${Date.now()}` }, id).then(
        (response) => {
          expect(response.status).to.eq(403);
          expect(JSON.stringify(response.body)).to.match(/default branch/i);
        }
      )
    );
    cy.gitSyncGoToDashboard();
    cy.get(GS.masterLockBanner).should("be.visible");
  });

  it("should not offer Clone on the locked default branch but offer it on a feature branch [ATC-03]", () => {
    cy.gitSyncGoToDashboard();
    cy.gitSyncSwitchBranch(data.branch);
    viewAppCardOptions(data.appName);
    cy.get(commonSelectors.appCardOptions(commonText.cloneAppOption)).should("be.visible");

    cy.get("body").type("{esc}");
    cy.gitSyncSwitchBranch("master");
    cy.get(GS.masterLockBanner).should("be.visible");
    cy.get("body").then(($body) => {
      if ($body.find(`[data-cy$="-card"]:contains("${data.appName}")`).length) {
        viewAppCardOptions(data.appName);
        cy.get(commonSelectors.appCardOptions(commonText.cloneAppOption)).should(($el) => {
          expect($el.length === 0 || $el.is(":disabled") || $el.hasClass("disabled"), "clone locked").to.be.true;
        });
      }
    });
  });

  it("should refuse invalid branch names in the create dialog [ATC-04]", () => {
    cy.intercept("POST", "**/api/workspace-branches").as("createBranch");
    cy.gitSyncGoToDashboard();
    cy.get(GS.wsBranchHeader).click();
    cy.get(GS.wsCreateBranchBtn).click();

    const invalid = [
      ["has space", "Branch name cannot contain spaces"],
      ["bad/slash", "Branch name can only contain letters, numbers, hyphens, and underscores"],
      ["master", "This branch name is reserved"],
      [data.branch, "A branch with this name already exists"],
    ];
    invalid.forEach(([name, message]) => {
      cy.get(GS.branchNameInput).clear().type(name);
      cy.contains("button", "Create branch").click();
      cy.contains(message).should("be.visible");
    });
    cy.get("@createBranch.all").should("have.length", 0);
  });

  it("should disable delete for the default branch and refuse the request with 400 [ATC-05]", () => {
    cy.gitSyncGoToDashboard();
    cy.get(GS.wsBranchHeader).click();
    cy.get(GS.wsSwitchBranchBtn).click();
    cy.get(GS.switchBranchDefaultLabel).should("be.visible");
    cy.get(GS.wsBranchListItem("master")).within(() => {
      cy.get(".branch-delete-locked")
        .should("have.attr", "data-tooltip-content", "Cannot delete default branch")
        .click({ force: true });
    });
    cy.contains(".delete-branch-title", "Delete branch").should("not.exist");

    defaultBranchId().then((id) =>
      gitRequest("DELETE", `/api/workspace-branches/${id}`).then((response) => {
        expect(response.status).to.eq(400);
        expect(response.body.message).to.eq("Cannot delete the default branch");
      })
    );
  });
});
