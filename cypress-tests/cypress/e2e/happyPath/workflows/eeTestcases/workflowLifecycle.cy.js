import { fake } from "Fixtures/fake";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  chooseRowAction,
  dashboardRow,
  itemsDashboardSelector,
  rowMenuLabels,
  searchDashboard,
  visitItemsDashboard,
} from "Support/utils/platform/itemsDashboard";
import {
  cleanupApps,
  cleanupWorkflows,
  createWorkflowFromDashboard,
  navigateBackToWorkflowsDashboard,
  openWorkflowsDashboard,
  renameWorkflowFromCard,
} from "Support/utils/workflows/workFlows";
import { workflowsText } from "Texts/platform/workflows";

const noRow = (name) => cy.get(itemsDashboardSelector.rowCheckbox(name)).should("not.exist");

// Dashboard CRUD for workflows.

const data = {};

describe("Workflows - dashboard CRUD", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = fake.lastName.toLowerCase().replaceAll("[^A-Za-z]", "");
    data.renamedWorkflow = `${data.workflowName}renamed`;
    data.appName = `${data.workflowName}app`;
  });


  afterEach(() => {
    cleanupWorkflows([data.workflowName, data.renamedWorkflow]);
    cleanupApps([data.appName]);
  });

  it("A workflow created from the dashboard opens with a start node and stays on the dashboard after reload", () => {
    openWorkflowsDashboard();
    createWorkflowFromDashboard(data.workflowName);

    // A new workflow is seeded with exactly one start node, which cannot be deleted.
    cy.get(workflowSelector.startNode, { timeout: 20000 })
      .should("be.visible")
      .and("have.length", 1);

    navigateBackToWorkflowsDashboard();
    dashboardRow(data.workflowName).should("contain.text", data.workflowName);
    cy.reload();
    dashboardRow(data.workflowName).should("contain.text", data.workflowName);
  });

  it("The workflow row menu offers the workflow-specific actions and no Clone", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();

    rowMenuLabels(data.workflowName).then((labels) => {
      expect(labels).to.include.members([
        workflowsText.renameWorkflowOption,
        workflowsText.changeIconOption,
        workflowsText.moveToFolderOption,
        workflowsText.exportWorkflowOption,
        workflowsText.deleteWorkflowOption,
      ]);
      // Copying is an app-only action and must not be offered for workflows.
      expect(labels).not.to.include.members([workflowsText.cloneAppOption]);
      expect(labels).not.to.include.members([workflowsText.cloneWorkflowOption]);
      expect(labels).not.to.include.members([workflowsText.duplicateWorkflowOption]);
    });
  });

  it("A renamed workflow keeps its new name on the dashboard", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();

    renameWorkflowFromCard(data.workflowName, data.renamedWorkflow);

    dashboardRow(data.renamedWorkflow).should("contain.text", data.renamedWorkflow);
    cy.reload();
    dashboardRow(data.renamedWorkflow).should("exist");
    noRow(data.workflowName);
  });

  it("An empty or duplicate workflow name is rejected", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();

    // Empty name must not be submittable.
    cy.get(workflowSelector.workflowsCreateButton).click();
    cy.get(workflowSelector.workFlowNameInputField).clear();
    cy.get(workflowSelector.createWorkFlowsButton).should("be.disabled");

    // Duplicate name must be refused rather than creating a second workflow
    // sharing the name. The name pre-check answers 400 "This app name is
    // already taken." (shown as a toast); a DB-constraint clash answers 409,
    // shown inline as "Workflow name already exists".
    cy.intercept("POST", "/api/workflows").as("createWorkflow");
    cy.get(workflowSelector.workFlowNameInputField).type(data.workflowName);
    cy.get(workflowSelector.createWorkFlowsButton).click();
    cy.wait("@createWorkflow")
      .its("response.statusCode")
      .should("be.oneOf", [400, 409]);
    cy.contains(/already (taken|exists)/).should("be.visible");
  });

  it("Deleting a workflow from the dashboard removes its row after confirmation", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();

    // Cancelling the confirmation keeps the workflow.
    chooseRowAction(data.workflowName, workflowsText.deleteWorkflowOption);
    cy.get(itemsDashboardSelector.dialogMessage).should(
      "have.text",
      workflowsText.workflowDeleteMessage(data.workflowName)
    );
    cy.get(itemsDashboardSelector.dialogCancelButton).click();
    cy.get('[role="dialog"]').should("not.exist");
    dashboardRow(data.workflowName).should("exist");

    // Confirming removes the row.
    cy.intercept("DELETE", "/api/apps/*").as("workflowDeleted");
    chooseRowAction(data.workflowName, workflowsText.deleteWorkflowOption);
    cy.get(workflowSelector.deleteWorkflowButton).click();
    cy.wait("@workflowDeleted");
    noRow(data.workflowName);
  });

  it("Workflows and apps do not leak into each other's dashboards", () => {
    cy.apiCreateWorkflow(data.workflowName);
    cy.apiCreateApp(data.appName);

    openWorkflowsDashboard();
    dashboardRow(data.workflowName).should("exist");
    noRow(data.appName);

    visitItemsDashboard("front-end");
    dashboardRow(data.appName).should("exist");
    noRow(data.workflowName);
  });

  it("Dashboard search matches a workflow by name and reflects a rename", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();

    searchDashboard(data.workflowName);
    dashboardRow(data.workflowName).should("exist");

    searchDashboard("");
    renameWorkflowFromCard(data.workflowName, data.renamedWorkflow);

    searchDashboard(data.renamedWorkflow);
    dashboardRow(data.renamedWorkflow).should("exist");

    // The renamed workflow's name still contains the old one, so only an exact-name row proves the rename.
    searchDashboard(data.workflowName);
    dashboardRow(data.renamedWorkflow).should("exist");
    noRow(data.workflowName);
  });
});
