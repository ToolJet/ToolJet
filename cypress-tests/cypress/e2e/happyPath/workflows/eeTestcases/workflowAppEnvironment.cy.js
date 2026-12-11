import { fake } from "Fixtures/fake";
import { workflowsText } from "Texts/platform/workflows";
import {
  previewWorkflowQueryInApp,
  releaseWorkflow,
  cleanupWorkflows,
  cleanupApps,
} from "Support/utils/workflows/workFlows";
import { createVersionFromDraft, promoteEnv } from "Support/utils/platform/multiEnv";
import {
  findConstantByName,
  deleteConstantFromAllEnvironmentsByName,
} from "Support/utils/platform/apiUtils/apiWSConstants";

const data = {};

const queryListItem = (name) => `[data-cy="list-query-${name.toLowerCase()}"]`;

// Needs a licence with multiple environments.
describe("Workflows - environment of a run started from an app", () => {
  beforeEach(() => {
    const stamp = Date.now();
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase().replace(/[^a-z]/g, "")}env${stamp}`;
    data.appName = `${data.workflowName}-app`;
    data.constantName = `wfenv${stamp}`;
    data.devValue = `dev-${stamp}`;
    data.stagingValue = `staging-${stamp}`;

    cy.apiCreateWorkspaceConstant(data.constantName, data.devValue, ["Global"], [
      "development",
      "staging",
      "production",
    ]);
    findConstantByName(data.constantName).then((constant) =>
      cy.apiUpdateWsConstant(constant.id, data.stagingValue, "staging")
    );

    cy.apiCreateWorkflowApp(data.workflowName);
    cy.apiFetchWorkflowContext();
    cy.apiGetDataSourceId("runjs");
    cy.apiCreateWorkflowNode("runjs", "runjs1", {
      code: `return constants.${data.constantName}`,
      parameters: [],
    });
    cy.apiWireWorkflowDefinition({
      processingNodeName: "runjs1",
      processingKind: "runjs",
      defaultParams: "{}",
      responseCode: workflowsText.responseNodeQuery,
      responseStatus: "200",
    });
    releaseWorkflow(data.workflowName);
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
    cleanupApps([data.appName]);
    deleteConstantFromAllEnvironmentsByName(data.constantName);
  });

  it("should run the workflow in the environment the app is open in [ATC-01]", () => {
    cy.apiCreateApp(data.appName);
    cy.openApp();
    cy.addWorkflowInApp(data.workflowName);

    cy.intercept("POST", "/api/workflow_executions/*/trigger").as("devRun");
    previewWorkflowQueryInApp(data.devValue).then((result) => {
      expect(result.executionStatus).to.equal("completed");
      expect(result.data).to.equal(data.devValue);
    });
    cy.wait("@devRun").its("request.body.environmentId").should("eq", Cypress.env("environmentId"));

    createVersionFromDraft("v1");
    promoteEnv("development");

    cy.get(queryListItem(data.workflowName)).click();
    cy.intercept("POST", "/api/workflow_executions/*/trigger").as("stagingRun");
    previewWorkflowQueryInApp(data.stagingValue).then((result) => {
      expect(result.executionStatus).to.equal("completed");
      expect(result.data).to.equal(data.stagingValue);
    });
    cy.wait("@stagingRun")
      .its("request.body.environmentId")
      .should("not.eq", Cypress.env("environmentId"));
  });
});
