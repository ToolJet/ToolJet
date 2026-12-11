import { fake } from "Fixtures/fake";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  buildLinearWorkflow,
  runWorkflowFromEditor,
  findExecutionNode,
  cleanupWorkflows,
} from "Support/utils/workflows/workFlows";
import { workflowsText } from "Texts/platform/workflows";

const data = {};

const pythonBundleStatus = () =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        url: `${Cypress.env("server_host")}/api/workflows/${Cypress.env("editingVersionId")}/bundle/python/status`,
        headers,
      })
      .its("body")
  );

const waitForPythonBundle = (expected, attempts = 60) =>
  pythonBundleStatus().then((body) => {
    if (body.status === expected || attempts <= 0) return body;
    cy.wait(3000);
    return waitForPythonBundle(expected, attempts - 1);
  });

const buildPythonWorkflow = (code) =>
  buildLinearWorkflow({
    blockLabel: workflowsText.runpyNodeLabel,
    nodeName: workflowsText.runpy,
    inputField: workflowsText.runpyInputField,
    query: code,
    responseReturn: workflowsText.runpyResponseNodeQuery,
  });

// Needs a server image with Python available to the workflow runner.
describe("Workflows - Python step", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-python-${Date.now()}`;
    cy.apiCreateWorkflow(data.workflowName);
    cy.apiFetchWorkflowContext();
    cy.openWorkflow();
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
  });

  it("should run a Python step and show its value in the logs [ATC-01]", () => {
    buildPythonWorkflow(workflowsText.runpyNodeCode);

    runWorkflowFromEditor().then((result) => {
      expect(result.executionStatus).to.equal("completed");
      data.executionId = result.executionId;
    });

    cy.get(workflowSelector.logsPanel).should("be.visible");
    cy.get(workflowSelector.runLogRow).first().click();
    cy.get(workflowSelector.runNodeName(workflowsText.runpy)).click();
    cy.get(workflowSelector.runNodeTab("output")).click();
    cy.get(workflowSelector.optionsColumn).should("contain.text", "42");

    cy.then(() =>
      cy.apiGetWorkflowExecutionNodes(data.executionId).then((nodes) => {
        const step = findExecutionNode(nodes, workflowsText.runpy);
        expect(step.executed).to.equal(true);
        expect(step.result.data).to.equal(42);
      })
    );
  });

  it("should fail the run at a Python step with a syntax error and log the error [ATC-02]", () => {
    buildPythonWorkflow(workflowsText.runpySyntaxErrorCode);

    runWorkflowFromEditor().then((result) => {
      expect(result.executionStatus).to.equal("failed");
      data.executionId = result.executionId;
    });

    cy.get(workflowSelector.logsPanel)
      .should("be.visible")
      .and("contain.text", workflowsText.runpy)
      .and("contain.text", "SyntaxError");

    cy.then(() =>
      cy.apiGetWorkflowExecution(data.executionId).then((execution) => {
        expect(execution.status).to.equal("failure");
        expect(JSON.stringify(execution.logs)).to.include("SyntaxError");
      })
    );
    cy.then(() =>
      cy.apiGetWorkflowExecutionNodes(data.executionId).then((nodes) => {
        const step = findExecutionNode(nodes, workflowsText.runpy);
        const response = findExecutionNode(nodes, "response1");
        expect(step.executed).to.equal(true);
        expect(response?.executed ?? false).to.equal(false);
      })
    );
  });

  it("should add a Python package through requirements.txt and use it in a Python step [ATC-03]", () => {
    cy.intercept("PUT", "**/api/workflows/*/packages/python").as("updatePythonPackages");

    cy.get(workflowSelector.leftSidebarIcon("library")).click();
    cy.contains("button", workflowsText.addPythonLibraryButton).click();
    cy.get(".modal .cm-content").click().type(workflowsText.pythonRequirement);
    cy.get(".action-btn-search-modal").should("contain.text", workflowsText.modifyRequirementsButton).click();

    cy.wait("@updatePythonPackages").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body.success).to.eq(true);
      expect(request.body.dependencies).to.include(workflowsText.pythonRequirement);
    });
    waitForPythonBundle("ready").its("status").should("eq", "ready");
    cy.contains(workflowSelector.installedLibraryName, workflowsText.pythonPackageName).should("be.visible");
    cy.get(workflowSelector.leftSidebarIcon("library")).click();

    buildPythonWorkflow(workflowsText.pythonPackageUsageCode);
    runWorkflowFromEditor().then((result) => {
      expect(result.executionStatus).to.equal("completed");
      cy.apiGetWorkflowExecutionNodes(result.executionId).then((nodes) => {
        expect(findExecutionNode(nodes, workflowsText.runpy).result.data).to.equal(true);
      });
    });
  });
});
