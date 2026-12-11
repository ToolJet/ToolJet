import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  buildLinearWorkflow,
  runWorkflowFromEditor,
  findExecutionNode,
  cleanupWorkflows,
} from "Support/utils/workflows/workFlows";
import { workflowsText } from "Texts/platform/workflows";

// Needs npm reachable from the server under test.
const data = {};

const bundleStatus = () =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        url: `${Cypress.env("server_host")}/api/workflows/${Cypress.env("editingVersionId")}/bundle/javascript/status`,
        headers,
      })
      .its("body")
  );

const waitForBundle = (expected, attempts = 40) =>
  bundleStatus().then((body) => {
    if (body.status === expected || attempts <= 0) return body;
    cy.wait(3000);
    return waitForBundle(expected, attempts - 1);
  });

const openLibraries = () => cy.get(workflowSelector.leftSidebarIcon("library")).click();

describe("Workflows - JavaScript libraries", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-libs-${Date.now()}`;
    cy.apiCreateWorkflow(data.workflowName);
    cy.apiFetchWorkflowContext();
    cy.openWorkflow();
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
  });

  it("should search for a library, add it, wait for the build and use it in a step [ATC-01]", () => {
    cy.intercept("GET", "**/api/workflows/packages/javascript/search*").as("searchLibraries");
    cy.intercept("PUT", "**/api/workflows/*/packages/javascript").as("updatePackages");

    openLibraries();
    cy.contains("button", workflowsText.addJsLibraryButton).click();
    cy.get(workflowSelector.librarySearchInput).type(workflowsText.jsLibraryName);
    cy.wait("@searchLibraries").its("response.statusCode").should("eq", 200);
    cy.contains(workflowSelector.libraryResult, workflowsText.jsLibraryName).click();
    cy.contains("button", workflowsText.addSelectedLibrariesButton).click();

    cy.wait("@updatePackages").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body.success).to.eq(true);
      expect(request.body.dependencies).to.have.property(workflowsText.jsLibraryName);
    });
    waitForBundle("ready").its("status").should("eq", "ready");
    cy.contains(workflowSelector.installedLibraryName, workflowsText.jsLibraryName).should("be.visible");
    openLibraries();

    buildLinearWorkflow({
      blockLabel: workflowsText.runjsNodeLabel,
      nodeName: workflowsText.runjs,
      inputField: workflowsText.runjsInputField,
      query: workflowsText.jsLibraryUsageCode,
      responseReturn: workflowsText.responseNodeQuery,
    });

    runWorkflowFromEditor().then((result) => {
      expect(result.executionStatus).to.equal("completed");
      cy.apiGetWorkflowExecutionNodes(result.executionId).then((nodes) => {
        expect(findExecutionNode(nodes, workflowsText.runjs).result.data).to.equal(true);
      });
    });
  });

  it("should show the error when a library cannot be built [ATC-02]", () => {
    cy.intercept("PUT", "**/api/workflows/*/packages/javascript").as("updatePackages");

    openLibraries();
    cy.get(workflowSelector.jsDependencySection).find("button").first().click();
    cy.get(workflowSelector.libraryModalEditor).clearAndTypeOnCodeMirror(
      workflowsText.brokenPackageJson
    );
    cy.contains("button", workflowsText.modifyPackageJsonButton).click();

    cy.wait("@updatePackages").its("response.statusCode").should("eq", 200);
    waitForBundle("failed").then((body) => {
      expect(body.status).to.eq("failed");
      expect(body.error).to.be.a("string").and.not.be.empty;
      cy.get(commonSelectors.toastMessage).should("contain.text", body.error.slice(0, 40));
    });
  });
});
