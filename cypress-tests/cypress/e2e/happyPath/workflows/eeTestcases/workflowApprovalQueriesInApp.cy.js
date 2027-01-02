import { fake } from "Fixtures/fake";
import {
  workflowSelector,
  approvalQuerySelector,
} from "Selectors/platform/workflows";
import { commonWidgetSelector } from "Selectors/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import {
  cleanupWorkflows,
  cleanupApps,
  getWorkflowReference,
} from "Support/utils/workflows/workFlows";
import {
  createHumanWorkflow,
  runUntilWaiting,
  asUser,
  deleteApproverUsers,
  getUserIdByEmail,
} from "Support/utils/workflows/workflowApprovals";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { humanText } from "Texts/platform/workflows";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  pageLoadTimeout: 120000,
  defaultCommandTimeout: 45000,
};

const WORKFLOWS_DATA_SOURCE = "workflowsdefault";
const LIST_ROUTE = "/api/workflow-approvals?*";
const RESOLVE_ROUTE = "/api/workflow-approvals/by-id/*/resolve";
const RESULT_TEXT = "approvalresult";

const data = {};

// The query editor lists workflows by co_relation_id, so saved queries use it too.
const getHumanWorkflowReference = () =>
  getWorkflowReference(data.workflowName, Cypress.env("workflowId"));

const addApprovalQueryToApp = (queryName, options) =>
  cy.apiAddQueryToApp({
    queryName,
    options,
    dataSourceName: WORKFLOWS_DATA_SOURCE,
    dsKind: "workflows",
  });

const openSavedQuery = (queryName) => {
  openQueriesPanel();
  cy.get(dataSourceSelector.listQuery(queryName)).click();
};

// A Text component bound to the query, the way an app shows a query's result.
const addResultText = (value) =>
  cy.apiAddComponentToApp(data.appName, RESULT_TEXT, {}, "Text", value);

// The canvas is no longer empty once it has the Text, so wait for the Text instead.
const openAppWithResultText = () =>
  cy.then(() =>
    cy.openApp(
      "",
      Cypress.env("workspaceId"),
      Cypress.env("appId"),
      commonWidgetSelector.draggableWidget(RESULT_TEXT)
    )
  );

const resultText = () => cy.get(commonWidgetSelector.draggableWidget(RESULT_TEXT));

const triggerQuery = (buttonSelector, routeMethod, route) => {
  cy.intercept(routeMethod, route).as("approvalOperation");
  cy.get(buttonSelector).click();
  return cy.wait("@approvalOperation");
};

const runPreview = (routeMethod, route) =>
  triggerQuery(dataSourceSelector.queryPreviewButton, routeMethod, route);

// Preview only fills the preview panel. Run is what an app's own events use: it also sets the
// query's data and error, which is what components on the canvas read.
const runQuery = (routeMethod, route) =>
  triggerQuery(dataSourceSelector.queryCreateAndRunButton, routeMethod, route);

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
    data.builderEmail = null;
  });

  afterEach(() => {
    // A test may end signed in as the builder, who cannot delete the admin's workflow.
    cy.apiLogin();
    cy.visit("/");
    cleanupWorkflows([data.workflowName]);
    cleanupApps([data.appName]);
    cy.then(() => {
      if (data.builderEmail) deleteApproverUsers([data.builderEmail]);
    });
  });

  it("A Workflows query offers Execute, List approvals and Resolve request, and starts on Execute", () => {
    cy.apiCreateApp(data.appName);
    cy.openApp();
    cy.addWorkflowsQueryInApp();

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
      getHumanWorkflowReference().then((workflowReference) => {
        cy.apiCreateApp(data.appName);
        cy.openApp();
        cy.addWorkflowsQueryInApp();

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
          expect(url.searchParams.get("workflow_id")).to.equal(workflowReference);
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
      addResultText("{{queries.approveRequest.data.requestId}}");
      openAppWithResultText();
      openSavedQuery("approveRequest");

      runQuery("POST", RESOLVE_ROUTE).then(({ request: http, response }) => {
        expect(http.url).to.include(`/by-id/${request.id}/resolve`);
        expect(http.body.outcome).to.equal("approved");
        expect(response.statusCode).to.equal(201);
      });
      resultText().should("contain.text", request.id);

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
        getHumanWorkflowReference().then((workflowReference) => {
          cy.apiCreateApp(data.appName);
          addApprovalQueryToApp("secondPage", {
            operation: "listApprovals",
            approvalWorkflowId: workflowReference,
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
            // Newest first, so page 1 holds the second request and page 2 the first one.
            expect(secondRequest.id).to.not.equal(firstRequest.id);
            expect(response.body.requests.map((row) => row.id)).to.deep.equal([
              firstRequest.id,
            ]);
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

      getHumanWorkflowReference().then((workflowReference) => {
        cy.apiCreateApp(data.appName);
        addApprovalQueryToApp("pendingApprovals", {
          operation: "listApprovals",
          approvalWorkflowId: workflowReference,
          approvalStatuses: ["pending"],
        });
        addApprovalQueryToApp("resolvedApprovals", {
          operation: "listApprovals",
          approvalWorkflowId: workflowReference,
          approvalStatuses: ["resolved"],
        });
        addResultText(
          "{{queries.resolvedApprovals.data.requests[0].id}} {{queries.resolvedApprovals.data.requests[0].resolvedOutcome}}"
        );
        openAppWithResultText();

        openSavedQuery("pendingApprovals");
        runPreview("GET", LIST_ROUTE)
          .its("response.body.requests")
          .should("have.length", 0);

        openSavedQuery("resolvedApprovals");
        runQuery("GET", LIST_ROUTE).then(({ response }) => {
          expect(response.body.requests).to.have.length(1);
          const row = response.body.requests[0];
          expect(row.id).to.equal(request.id);
          expect(row.status).to.equal("resolved");
          expect(row.resolvedOutcome).to.equal("approved");
          expect(row.canResolve).to.equal(false);
        });
        resultText().should("contain.text", `${request.id} approved`);
      });
    });
  });

  it("Resolving a request that was already resolved is refused in the app, and the run keeps its first decision", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      cy.apiCreateApp(data.appName);
      addApprovalQueryToApp("approveRequest", {
        operation: "resolveRequest",
        requestId: request.id,
        outcome: "approved",
        resolveInput: [],
      });
      addApprovalQueryToApp("rejectRequest", {
        operation: "resolveRequest",
        requestId: request.id,
        outcome: "rejected",
        resolveInput: [],
      });
      addResultText("{{queries.rejectRequest.error.message}}");
      openAppWithResultText();

      openSavedQuery("approveRequest");
      runQuery("POST", RESOLVE_ROUTE).its("response.statusCode").should("equal", 201);
      cy.apiWaitForExecutionToFinish(request.executionId);

      openSavedQuery("rejectRequest");
      runQuery("POST", RESOLVE_ROUTE).then(({ response }) => {
        expect(response.statusCode).to.equal(409);
        expect(response.body.message).to.equal(humanText.requestNotPendingError);
      });
      resultText().should("contain.text", humanText.requestNotPendingError);

      cy.apiGetExecutionNode("response_approved", request.executionId)
        .its("executed")
        .should("equal", true);
      cy.apiGetExecutionNode("response_rejected", request.executionId)
        .its("executed")
        .should("equal", false);
    });
  });

  it("A builder who is not an approver is refused in the app, and the request stays pending", () => {
    data.builderEmail = fake.email.toLowerCase();
    cy.apiFullUserOnboarding(fake.firstName, data.builderEmail, "builder");
    cy.apiLogin();
    getUserIdByEmail("dev@tooljet.io").then((adminId) =>
      createHumanWorkflow(data.workflowName, {
        human: {
          approvers: { users: [adminId], groups: [], dynamic: "", tokenBypass: true },
        },
      })
    );
    runUntilWaiting().then((request) => {
      asUser(data.builderEmail);
      cy.visit("/");
      cy.apiCreateApp(data.appName);
      addApprovalQueryToApp("approveRequest", {
        operation: "resolveRequest",
        requestId: request.id,
        outcome: "approved",
        resolveInput: [],
      });
      addResultText("{{queries.approveRequest.error.message}}");
      openAppWithResultText();
      openSavedQuery("approveRequest");

      runQuery("POST", RESOLVE_ROUTE).then(({ response }) => {
        expect(response.statusCode).to.equal(403);
        expect(response.body.message).to.equal(humanText.notAuthorizedError);
      });
      resultText().should("contain.text", humanText.notAuthorizedError);

      cy.apiLogout();
      cy.apiLogin();
      cy.apiListApprovals({ status: "pending", execution_id: request.executionId })
        .its("body.requests")
        .should((requests) =>
          expect(requests.map((row) => row.id)).to.deep.equal([request.id])
        );
    });
  });
});
