import { fake } from "Fixtures/fake";
import {
  cleanupWorkflows,
  wfStartNode,
  wfResponseNode,
  wfEdge,
  workflowDefinition,
} from "Support/utils/workflows/workFlows";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  defaultCommandTimeout: 45000,
};

const data = {};

// Starts an async run the way an app does and returns the trigger result.
const triggerAsyncRun = () =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/workflow_executions/${Cypress.env("editingVersionId")}/trigger`,
        headers: {
          ...headers,
          "Content-Type": "application/json",
          "tj-workspace-id": Cypress.env("workspaceId"),
        },
        body: {
          executeUsing: "version",
          appVersionId: Cypress.env("editingVersionId"),
          environmentId: Cypress.env("environmentId"),
          params: {},
          syncExecution: false,
        },
      })
      .then((response) => {
        expect(response.status).to.equal(201);
        return response.body.result;
      })
  );

const streamUrl = (executionId, token) =>
  `${Cypress.env("server_host")}/api/workflow_executions/${executionId}/stream${
    token === undefined ? "" : `?token=${encodeURIComponent(token)}`
  }`;

// start → response, so each run finishes at once and its stream closes after the final event.
const createQuickWorkflow = (workflowName) => {
  cy.apiCreateWorkflowApp(workflowName);
  cy.apiFetchWorkflowContext();
  cy.apiSaveWorkflowDefinition(
    workflowDefinition({
      nodes: [wfStartNode(), wfResponseNode("response", "return { ok: true }")],
      edges: [wfEdge("start", "response")],
    })
  );
};

const startFinishedRun = () =>
  triggerAsyncRun().then((result) =>
    cy
      .apiWaitForExecutionStatus("success", result.executionId)
      .then(() => result)
  );

const requestStream = (executionId, token) =>
  cy.request({
    url: streamUrl(executionId, token),
    headers: { Accept: "text/event-stream" },
    failOnStatusCode: false,
  });

describe("Workflows - run progress stream token", SLOW_API, () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-stream`;
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
  });

  it("A run started from an app gets a stream token, and its progress stream opens with that token", () => {
    createQuickWorkflow(data.workflowName);
    startFinishedRun().then((result) => {
      expect(result.status).to.equal("workflow_triggered");
      expect(result.executionId).to.be.a("string").and.not.be.empty;
      expect(result.streamToken).to.be.a("string").and.not.be.empty;

      requestStream(result.executionId, result.streamToken).then((response) => {
        expect(response.status).to.equal(200);
        expect(response.headers["content-type"]).to.include("text/event-stream");
        expect(response.body).to.include("data:");
      });
    });
  });

  it("The progress stream refuses a request with no token, a changed token or another run's token", () => {
    createQuickWorkflow(data.workflowName);
    startFinishedRun().then((first) => {
      startFinishedRun().then((second) => {
        const tampered = `${first.streamToken.slice(0, -2)}${
          first.streamToken.endsWith("aa") ? "bb" : "aa"
        }`;
        [undefined, "", tampered, second.streamToken].forEach((token) => {
          requestStream(first.executionId, token).then((response) => {
            expect(response.status, `token: ${token}`).to.equal(401);
            expect(response.body.message).to.equal(
              "A valid stream token is required"
            );
          });
        });

        // The right token still opens the stream of its own run.
        requestStream(second.executionId, second.streamToken)
          .its("status")
          .should("equal", 200);
      });
    });
  });
});
