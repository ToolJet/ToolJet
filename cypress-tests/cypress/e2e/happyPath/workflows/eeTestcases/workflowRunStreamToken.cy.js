import { fake } from "Fixtures/fake";
import { commonWidgetSelector } from "Selectors/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  cleanupWorkflows,
  cleanupApps,
  getWorkflowReference,
  releaseWorkflow,
  wfStartNode,
  wfResponseNode,
  wfEdge,
  workflowDefinition,
} from "Support/utils/workflows/workFlows";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  pageLoadTimeout: 120000,
  defaultCommandTimeout: 45000,
};

const data = {};

// Starts an async run with the workflow editor's request and returns the trigger result.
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
const createQuickWorkflow = (workflowName, responseCode = "return { ok: true }") => {
  cy.apiCreateWorkflowApp(workflowName);
  cy.apiFetchWorkflowContext();
  cy.apiSaveWorkflowDefinition(
    workflowDefinition({
      nodes: [wfStartNode(), wfResponseNode("response", responseCode)],
      edges: [wfEdge("start", "response")],
    })
  );
};

const startFinishedRun = () =>
  triggerAsyncRun().then((result) =>
    cy.apiWaitForExecutionToFinish(result.executionId).then((run) => {
      expect(run.status).to.equal("success");
      return result;
    })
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
    data.appName = `${data.workflowName}-app`;
  });

  afterEach(() => {
    cleanupApps([data.appName]);
    cleanupWorkflows([data.workflowName]);
  });

  it("An app with synchronous run turned off follows the run through its stream token and shows the result", () => {
    const resultText = commonWidgetSelector.draggableWidget("asyncresult");
    createQuickWorkflow(data.workflowName, "return { message: 'finished in the background' }");
    releaseWorkflow(data.workflowName);

    cy.then(() => getWorkflowReference(data.workflowName, Cypress.env("workflowId"))).then(
      (workflowId) => {
        cy.apiCreateApp(data.appName);
        cy.apiAddQueryToApp({
          queryName: "runInBackground",
          options: { operation: "execute", workflowId, params: [] },
          dataSourceName: "workflowsdefault",
          dsKind: "workflows",
        });
      }
    );
    cy.apiAddComponentToApp(
      data.appName,
      "asyncresult",
      {},
      "Text",
      "{{queries.runInBackground.data.message}}"
    );
    cy.then(() =>
      cy.openApp("", Cypress.env("workspaceId"), Cypress.env("appId"), resultText)
    );

    openQueriesPanel();
    cy.get(dataSourceSelector.listQuery("runInBackground")).click();
    // The run is authorized against the saved query, so wait until the switch has been saved.
    cy.intercept("PATCH", "/api/data-queries/**", (req) => {
      if (req.body?.options?.syncExecution === false) req.alias = "syncTurnedOff";
    });
    cy.get(workflowSelector.syncExecutionToggle).should("be.checked").click({ force: true });
    cy.wait("@syncTurnedOff").its("response.statusCode").should("equal", 200);

    cy.intercept("POST", "/api/workflow_executions/*/trigger").as("appRun");
    cy.intercept("GET", "/api/workflow_executions/*/stream*").as("appStream");
    cy.get(dataSourceSelector.queryCreateAndRunButton).click();

    cy.wait("@appRun").then(({ request, response }) => {
      expect(request.body.executeUsing).to.equal("app");
      expect(request.body.syncExecution).to.equal(false);
      const { result } = response.body;
      expect(result.status).to.equal("workflow_triggered");

      cy.wait("@appStream").then(({ request: stream }) => {
        const url = new URL(stream.url);
        expect(url.pathname).to.include(`/${result.executionId}/stream`);
        // Compared as a yes/no so a failure does not print the token.
        expect(
          !!result.streamToken && url.searchParams.get("token") === result.streamToken,
          "the app opens the stream with the token of its own run"
        ).to.equal(true);
      });
    });
    cy.get(resultText).should("contain.text", "finished in the background");
  });

  it("An asynchronous run returns a stream token, and its progress stream opens with that token", () => {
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
        // Named, so a failure says which one was let in without printing a token to the CI log.
        [
          ["no token", undefined],
          ["an empty token", ""],
          ["a changed token", tampered],
          ["another run's token", second.streamToken],
        ].forEach(([label, token]) => {
          requestStream(first.executionId, token).then((response) => {
            expect(response.status, label).to.equal(401);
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
