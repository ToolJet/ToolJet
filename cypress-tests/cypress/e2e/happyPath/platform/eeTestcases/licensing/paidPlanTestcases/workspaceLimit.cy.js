import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import {
  closeUsageDialog,
  dismissLimitDialog,
  verifyLimitIndicator,
  verifyLimitReachedDialog,
} from "Support/utils/license";

describe("License - Workspace Limits", () => {
  let workspace1Id;
  let workspace2Id;

  const toSlug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const openCreateWorkspaceDialog = () => {
    cy.visit("/my-workspace");
    cy.get(commonSelectors.workspaceName).click();
    cy.get(commonSelectors.addWorkspaceButton).click();
  };

  beforeEach(() => {
    workspace1Id = undefined;
    workspace2Id = undefined;
    cy.apiLogin();
    cy.apiUpdateLicense("workspace");
    cy.apiDeleteAllWorkspaces();
  });

  afterEach(() => {
    [workspace1Id, workspace2Id]
      .filter(Boolean)
      .forEach((id) => cy.apiArchiveWorkspace(id));
    cy.apiUpdateLicense("valid");
  });

  it("should show the usage indicator near the workspace limit and open the limit dialog at the limit", () => {
    const workspace1Name = `${fake.companyName}-Workspace-1`;
    const workspace2Name = `${fake.companyName}-Workspace-2`;

    cy.apiCreateWorkspace(workspace1Name, toSlug(workspace1Name)).then((res) => {
      workspace1Id = res.body.organization_id;
    });

    openCreateWorkspaceDialog();
    cy.get('[data-cy="create-workspace-title"]').should("be.visible");
    verifyLimitIndicator("2/3");
    closeUsageDialog();

    cy.apiCreateWorkspace(workspace2Name, toSlug(workspace2Name)).then((res) => {
      workspace2Id = res.body.organization_id;
    });

    openCreateWorkspaceDialog();
    verifyLimitReachedDialog("workspace", "3/3");
    cy.get('[data-cy="create-workspace-title"]').should("not.exist");
    dismissLimitDialog();
  });
});
