import { fake } from "Fixtures/fake";
import {
  workflowSelector,
  approvalQuerySelector,
} from "Selectors/platform/workflows";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { cleanupWorkflows, cleanupApps } from "Support/utils/workflows/workFlows";
import {
  createHumanWorkflow,
  runUntilWaiting,
} from "Support/utils/workflows/workflowApprovals";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  pageLoadTimeout: 120000,
  defaultCommandTimeout: 45000,
};

const WORKFLOWS_DATA_SOURCE = "workflowsdefault";
const LIST_ROUTE = "/api/workflow-approvals?*";
const RESOLVE_ROUTE = "/api/workflow-approvals/by-id/*/resolve";

const data = {};

// The query editor lists workflows by co_relation_id, so saved queries use it too.
const getWorkflowCoRelationId = () =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        url: `${Cypress.env("server_host")}/api/apps/${Cypress.env("workflowId")}`,
        headers: { ...headers, "tj-workspace-id": Cypress.env("workspaceId") },
        log: false,
      })
      .its("body.co_relation_id")
  );

const addApprovalQueryToApp = (queryName, options) =>
  cy.apiAddQueryToApp({
    queryName,
    options,
    dataSourceName: WORKFLOWS_DATA_SOURCE,
    dsKind: "workflows",
  });

const addWorkflowsQuery = () => {
  openQueriesPanel();
  cy.get(workflowSelector.showDSPopoverButton).should("be.visible").click();
  // Picking the data source creates the query under a temporary id. When that save returns, the
  // query panel is rebuilt with the real id, which closes an Operation menu opened before it.
  // The first autosave can only be sent with the real id, so wait for it as well.
  cy.intercept("POST", "/api/data-queries/data-sources/*/versions/*").as("workflowsQueryCreated");
  cy.intercept("PATCH", "/api/data-queries/*/versions/*").as("workflowsQueryAutosaved");
  // The picker slides in; click once the option has settled in view.
  cy.get(workflowSelector.workflowDataSourceOption)
    .should("be.visible")
    .scrollIntoView()
    .click();
  cy.wait("@workflowsQueryCreated").its("response.statusCode").should("be.oneOf", [200, 201]);
  cy.wait("@workflowsQueryAutosaved").its("response.statusCode").should("eq", 200);
  cy.get(approvalQuerySelector.operationControl).should("be.visible");
};

const openSavedQuery = (queryName) => {
  openQueriesPanel();
  cy.get(dataSourceSelector.listQuery(queryName)).click();
};

const runPreview = (routeMethod, route) => {
  cy.intercept(routeMethod, route).as("approvalOperation");
  cy.get(dataSourceSelector.queryPreviewButton).click();
  return cy.wait("@approvalOperation");
};

const pickOption = (controlSelector, optionSelector, label) => {
  cy.get(controlSelector).click();
  cy.get(optionSelector).contains(new RegExp(`^${label}$`)).click();
};

describe("Workflows - approval queries in an app", SLOW_API, () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-hitl-query`;
    data.appName = `${data.workflowName}-app`;
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
    cleanupApps([data.appName]);
  });

  it("A Workflows query offers Execute, List approvals and Resolve request, and starts on Execute", () => {
    cy.apiCreateApp(data.appName);
    cy.openApp();
    addWorkflowsQuery();

    cy.get(approvalQuerySelector.operationControl)
      .should("be.visible")
      .and("contain.text", "Execute");
    cy.get(workflowSelector.workflowDropdown).should("exist");

    cy.get(approvalQuerySelector.operationControl).click();
    // Retried until the menu has rendered all three options.
    cy.get(approvalQuerySelector.operationOption).should(($options) => {
      expect([...$options].map((option) => option.innerText.trim())).to.deep.equal([
        "Execute",
        "List approvals",
        "Resolve request",
      ]);
    });

    cy.get(approvalQuerySelector.operationOption).contains("List approvals").click();
    cy.get(approvalQuerySelector.workflowField).should("be.visible");
    cy.get(approvalQuerySelector.statusField).should("contain.text", "Pending");
    cy.get(workflowSelector.workflowDropdown).should("not.exist");

    pickOption(
      approvalQuerySelector.operationControl,
      approvalQuerySelector.operationOption,
      "Resolve request"
    );
    ["requestId", "executionId", "outcome"].forEach((key) =>
      cy.get(approvalQuerySelector.field(key)).should("be.visible")
    );
    cy.get(approvalQuerySelector.resolveInput).should("be.visible");
  });

  it("List approvals built in the query editor returns the pending request of the chosen workflow", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      getWorkflowCoRelationId().then((coRelationId) => {
        cy.apiCreateApp(data.appName);
        cy.openApp();
        addWorkflowsQuery();

        pickOption(
          approvalQuerySelector.operationControl,
          approvalQuerySelector.operationOption,
          "List approvals"
        );
        pickOption(
          approvalQuerySelector.workflowControl,
          approvalQuerySelector.workflowOption,
          data.workflowName
        );

        runPreview("GET", LIST_ROUTE).then(({ request: http, response }) => {
          const url = new URL(http.url);
          expect(url.searchParams.get("workflow_id")).to.equal(coRelationId);
          expect(url.searchParams.getAll("status")).to.deep.equal(["pending"]);
          expect(response.statusCode).to.equal(200);

          const ids = response.body.requests.map((row) => row.id);
          expect(ids).to.deep.equal([request.id]);
          const row = response.body.requests[0];
          expect(row.workflow.name).to.equal(data.workflowName);
          expect(row.executionId).to.equal(request.executionId);
          expect(row.nodeName).to.equal("human1");
          expect(row.canResolve).to.equal(true);
        });

        cy.get(dataSourceSelector.previewTabRaw).click();
        cy.get(dataSourceSelector.previewTabRawContainer).should(
          "contain.text",
          request.id
        );
      });
    });
  });

  it("Resolve request with a request id approves it from the app and the run continues down the approved branch", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      cy.apiCreateApp(data.appName);
      addApprovalQueryToApp("approveRequest", {
        operation: "resolveRequest",
        requestId: request.id,
        outcome: "approved",
        resolveInput: [],
      });
      cy.openApp();
      openSavedQuery("approveRequest");

      runPreview("POST", RESOLVE_ROUTE).then(({ request: http, response }) => {
        expect(http.url).to.include(`/by-id/${request.id}/resolve`);
        expect(http.body.outcome).to.equal("approved");
        expect(response.statusCode).to.equal(201);
      });
      cy.get(dataSourceSelector.previewTabRaw).click();
      cy.get(dataSourceSelector.previewTabRawContainer)
        .should("contain.text", "resolved")
        .and("contain.text", request.id);

      cy.apiWaitForExecutionStatus("success", request.executionId);
      cy.apiGetExecutionNode("response_approved", request.executionId).then(
        (node) => {
          expect(node.executed).to.equal(true);
          expect(node.result.data.outcome).to.equal("approved");
          expect(node.result.data.resolvedBy).to.equal(Cypress.env("user_id"));
        }
      );
      cy.apiGetExecutionNode("response_rejected", request.executionId)
        .its("executed")
        .should("equal", false);
    });
  });

  it("Resolve request with only an execution id rejects it and hands the app's input to the next step", () => {
    createHumanWorkflow(data.workflowName, {
      human: {
        inputSchema: [
          { name: "note", type: "text", label: "Note", required: false, default: "" },
        ],
      },
    });
    runUntilWaiting().then((request) => {
      cy.apiCreateApp(data.appName);
      addApprovalQueryToApp("rejectByExecution", {
        operation: "resolveRequest",
        executionId: request.executionId,
        outcome: "rejected",
        resolveInput: [{ id: "note-row", key: "note", value: "rejected from app" }],
      });
      cy.openApp();
      openSavedQuery("rejectByExecution");

      // The app finds the single pending request of the run, then resolves it.
      cy.intercept("GET", LIST_ROUTE).as("lookupPending");
      runPreview("POST", RESOLVE_ROUTE).then(({ request: http, response }) => {
        expect(http.url).to.include(`/by-id/${request.id}/resolve`);
        expect(http.body).to.deep.equal({
          outcome: "rejected",
          input: { note: "rejected from app" },
        });
        expect(response.statusCode).to.equal(201);
      });
      cy.get("@lookupPending").then(({ request: lookup }) => {
        const url = new URL(lookup.url);
        expect(url.searchParams.get("execution_id")).to.equal(request.executionId);
        expect(url.searchParams.getAll("status")).to.deep.equal(["pending"]);
      });

      cy.apiWaitForExecutionStatus("success", request.executionId);
      cy.apiGetExecutionNode("response_rejected", request.executionId).then(
        (node) => {
          expect(node.executed).to.equal(true);
          expect(node.result.data.outcome).to.equal("rejected");
          expect(node.result.data.input).to.deep.equal({
            note: "rejected from app",
          });
        }
      );
      cy.apiGetExecutionNode("response_approved", request.executionId)
        .its("executed")
        .should("equal", false);
    });
  });

  it("List approvals pages its results with the Page and Per page fields", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((firstRequest) => {
      runUntilWaiting().then((secondRequest) => {
        getWorkflowCoRelationId().then((coRelationId) => {
          cy.apiCreateApp(data.appName);
          addApprovalQueryToApp("secondPage", {
            operation: "listApprovals",
            approvalWorkflowId: coRelationId,
            approvalStatuses: ["pending"],
            page: "2",
            perPage: "1",
          });
          cy.openApp();
          openSavedQuery("secondPage");

          runPreview("GET", LIST_ROUTE).then(({ request: http, response }) => {
            const url = new URL(http.url);
            expect(url.searchParams.get("page")).to.equal("2");
            expect(url.searchParams.get("per_page")).to.equal("1");
            expect(response.body.meta).to.deep.include({
              page: 2,
              perPage: 1,
              total: 2,
            });
            expect(response.body.requests).to.have.length(1);
            expect([firstRequest.id, secondRequest.id]).to.include(
              response.body.requests[0].id
            );
          });
        });
      });
    });
  });

  it("List approvals filtered to Resolved shows a request resolved earlier with its outcome and no resolve action", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      cy.apiResolveApproval(request.id, "approved")
        .its("status")
        .should("equal", 201);
      cy.apiWaitForExecutionStatus("success", request.executionId);

      getWorkflowCoRelationId().then((coRelationId) => {
        cy.apiCreateApp(data.appName);
        addApprovalQueryToApp("pendingApprovals", {
          operation: "listApprovals",
          approvalWorkflowId: coRelationId,
          approvalStatuses: ["pending"],
        });
        addApprovalQueryToApp("resolvedApprovals", {
          operation: "listApprovals",
          approvalWorkflowId: coRelationId,
          approvalStatuses: ["resolved"],
        });
        cy.openApp();

        openSavedQuery("pendingApprovals");
        runPreview("GET", LIST_ROUTE)
          .its("response.body.requests")
          .should("have.length", 0);

        openSavedQuery("resolvedApprovals");
        runPreview("GET", LIST_ROUTE).then(({ response }) => {
          expect(response.body.requests).to.have.length(1);
          const row = response.body.requests[0];
          expect(row.id).to.equal(request.id);
          expect(row.status).to.equal("resolved");
          expect(row.resolvedOutcome).to.equal("approved");
          expect(row.canResolve).to.equal(false);
        });
      });
    });
  });
});
