import { fake } from "Fixtures/fake";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  wfStartNode,
  wfQueryNode,
  wfResponseNode,
  wfEdge,
  workflowDefinition,
  createRunjsQueries,
  runWorkflowFromEditor,
  cleanupWorkflows,
} from "Support/utils/workflows/workFlows";

// Must match WORKFLOW_TIMEOUT_SECONDS on the server under test.
const limitSeconds = Number(Cypress.env("workflowTimeoutSeconds") || 30);
const data = {};

describe("Workflows - whole-workflow timeout", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-timeout-${Date.now()}`;
    cy.apiCreateWorkflowApp(data.workflowName);
    cy.apiFetchWorkflowContext();
    createRunjsQueries({
      slow: `await new Promise((resolve) => setTimeout(resolve, ${(limitSeconds + 20) * 1000})); return 'done'`,
    }).then((ids) => {
      cy.apiSaveWorkflowDefinition(
        workflowDefinition({
          nodes: [wfStartNode(), wfQueryNode("slow", ids.slow), wfResponseNode("response", "return slow.data")],
          edges: [wfEdge("start", "slow"), wfEdge("slow", "response", "success")],
          queryIds: [ids.slow],
        })
      );
    });
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
  });

  it("should stop a run that passes the limit and show the timeout in the logs [ATC-01]", () => {
    cy.openWorkflow();

    runWorkflowFromEditor((limitSeconds + 60) * 1000).then((result) => {
      expect(result.executionStatus).to.equal("failed");
      data.executionId = result.executionId;
    });

    cy.get(workflowSelector.logsPanel)
      .should("be.visible")
      .and("contain.text", "Workflow timed out after")
      .and("contain.text", `(limit ${limitSeconds}s)`);

    cy.then(() =>
      cy.apiGetWorkflowExecution(data.executionId).then((execution) => {
        expect(execution.status).to.equal("failure");
        const logs = JSON.stringify(execution.logs);
        expect(logs).to.include("Workflow timed out after");
        expect(logs).to.include(`(limit ${limitSeconds}s)`);
        expect(logs).to.include('"slow"');
      })
    );
  });
});
