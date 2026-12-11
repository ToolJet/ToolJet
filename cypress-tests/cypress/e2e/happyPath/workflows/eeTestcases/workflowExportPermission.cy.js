import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { workflowsText } from "Texts/platform/workflows";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
  loginAsUser,
} from "Support/utils/platform/customGroupGranularAccess";

const data = {};

const openWorkflowCardMenu = (workflowName) => {
  cy.visit(`/${Cypress.env("workspaceSlug")}/workflows`);
  cy.get(commonSelectors.appCard(workflowName)).should("be.visible").realHover();
  cy.get(commonSelectors.appCard(workflowName))
    .parent()
    .find('[data-cy="app-card-menu-icon"]')
    .click({ force: true });
};

const exportAsCurrentUser = (body) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/v2/resources/export`,
      headers: { ...headers, "tj-workspace-id": Cypress.env("specWorkspaceId") },
      body,
      failOnStatusCode: false,
    })
  );

// Export needs workflow create plus edit on that workflow.
describe("Workflows - who may export a workflow", () => {
  beforeEach(() => {
    data.workflowName = `${fake.lastName.toLowerCase()}-export-${Date.now()}`;
    data.email = `wf-export-${Date.now()}@example.com`;
    createSpecWorkspace("wf-export");
    cy.then(() =>
      cy.apiFullUserOnboarding(
        fake.firstName,
        data.email,
        "builder",
        "password",
        Cypress.env("workspaceSlug")
      )
    );
    loginAsAdmin();
    cy.apiCreateWorkflow(data.workflowName);
  });

  afterEach(() => {
    archiveSpecWorkspace();
  });

  it("should let a builder with edit export a workflow and hide Export from a builder with view only [ATC-01]", () => {
    loginAsUser(data.email);
    cy.intercept("POST", "**/api/v2/resources/export*").as("exportWorkflow");
    openWorkflowCardMenu(data.workflowName);
    cy.get(commonSelectors.appCardOptions(workflowsText.exportWFOption)).click();
    cy.get('[data-cy="export-selected-version-button"]').click();
    cy.wait("@exportWorkflow").then(({ request, response }) => {
      expect(response.statusCode).to.equal(201);
      data.exportBody = request.body;
    });

    // Builders keep workflow create but lose edit on every workflow.
    loginAsAdmin();
    cy.apiDeleteGranularPermission("builder", ["workflow"]);
    cy.apiCreateGranularPermission(
      "builder",
      "Workflows",
      "workflow",
      { canEdit: false, canView: true, hideFromDashboard: false },
      []
    );

    loginAsUser(data.email);
    openWorkflowCardMenu(data.workflowName);
    cy.get(commonSelectors.appCardOptions(workflowsText.exportWFOption)).should(
      "not.exist"
    );
    cy.then(() =>
      exportAsCurrentUser(data.exportBody).its("status").should("equal", 403)
    );
  });
});
