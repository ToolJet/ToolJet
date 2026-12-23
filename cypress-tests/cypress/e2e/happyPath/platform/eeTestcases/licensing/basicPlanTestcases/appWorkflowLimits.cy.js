import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  closeUsageDialog,
  dismissLimitDialog,
  verifyLimitIndicator,
  verifyLimitReachedDialog,
} from "Support/utils/license";
import {
  chooseRowAction,
  importItemFromDevice,
  itemsDashboardSelector,
  visitItemsDashboard,
} from "Support/utils/platform/itemsDashboard";
import { visitWorkflowsList } from "Support/utils/workflows/workflowDashboard";

describe("License - App & Workflow Limits", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.apiDeleteAllApps();
  });

  it("should show the usage indicator near the app limit and open the limit dialog for create, duplicate and import at the limit", () => {
    const appName = `${fake.companyName}-Limit`;
    const extraAppName = `${appName}-Extra`;

    for (let i = 0; i < 2; i++) {
      cy.apiCreateApp(`${appName}-${i}`);
    }
    visitItemsDashboard("front-end");

    cy.get(commonSelectors.appCreateButton).click();
    cy.get(commonSelectors.createAppTitle).should("be.visible");
    verifyLimitIndicator("2/3");
    closeUsageDialog();

    cy.apiCreateApp(extraAppName);
    visitItemsDashboard("front-end");

    cy.get(commonSelectors.appCreateButton).click();
    verifyLimitReachedDialog("app", "3/3");
    dismissLimitDialog();

    chooseRowAction(`${appName}-0`, "Duplicate app");
    verifyLimitReachedDialog("app", "3/3");
    dismissLimitDialog();

    importItemFromDevice("cypress/fixtures/templates/one_version.json");
    verifyLimitReachedDialog("app", "3/3");
    dismissLimitDialog();

    cy.get(itemsDashboardSelector.anyRowCheckbox).should("have.length", 3);

    cy.apiGetAppIdByName(`${appName}-0`).then((id) => {
      cy.apiDeleteApp(id);
    });
    visitItemsDashboard("front-end");

    cy.get(commonSelectors.appCreateButton).click();
    cy.get(commonSelectors.createAppTitle).should("be.visible");
    verifyLimitIndicator("2/3");
    closeUsageDialog();

    cy.apiDeleteAllApps();
  });

  it("should show the usage indicator near the workflow limit and open the limit dialog at the limit", () => {
    const workflowName = `${fake.companyName}-Workflow`;

    cy.apiDeleteAllWorkflows();
    cy.apiCreateWorkflow(`${workflowName}-1`);
    visitWorkflowsList();

    cy.get(workflowSelector.workflowsCreateButton).click();
    cy.get('[data-cy="create-workflow-title"]').should("be.visible");
    verifyLimitIndicator("1/2");
    closeUsageDialog();

    cy.apiCreateWorkflow(`${workflowName}-2`);
    visitWorkflowsList();

    cy.get(workflowSelector.workflowsCreateButton).click();
    verifyLimitReachedDialog("workflow", "2/2");
    dismissLimitDialog();

    cy.get(itemsDashboardSelector.anyRowCheckbox).should("have.length", 2);

    cy.apiDeleteWorkflow(`${workflowName}-1`);
    visitWorkflowsList();

    cy.get(workflowSelector.workflowsCreateButton).click();
    cy.get('[data-cy="create-workflow-title"]').should("be.visible");
    verifyLimitIndicator("1/2");
    closeUsageDialog();

    cy.apiDeleteWorkflow(`${workflowName}-2`);
  });
});
