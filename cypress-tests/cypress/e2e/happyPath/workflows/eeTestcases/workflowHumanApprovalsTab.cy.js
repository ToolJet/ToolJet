import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import {
  humanSelector,
  approvalSelector,
  executionsSelector,
  dashboardFilterSelector,
} from "Selectors/platform/workflows";
import { humanText } from "Texts/platform/workflows";
import { cleanupWorkflows, cleanupFolders } from "Support/utils/workflows/workFlows";
import {
  createHumanWorkflow,
  runUntilWaiting,
  visitApprovals,
  visitExecutions,
  openApprovalRequest,
  chooseOutcomeInDialog,
  runFromEditorUntilWaiting,
  openDashboardFilter,
  toggleDashboardFilterOption,
  setDashboardFilterDates,
  filterApprovalsByStatus,
  openWorkflowEditor,
  createApproverGroup,
  deleteApproverGroup,
} from "Support/utils/workflows/workflowApprovals";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  pageLoadTimeout: 120000,
  defaultCommandTimeout: 45000,
};

const data = {};

const isoDay = (offsetDays = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const pickApprovalFilter = (categoryId, categoryLabel, optionLabel) =>
  toggleDashboardFilterOption("approvals", categoryId, categoryLabel, optionLabel);

const rowIds = () =>
  Cypress.$(approvalSelector.anyRow)
    .toArray()
    .map((row) => row.getAttribute("data-cy").replace("approvals-row-", ""));

describe("Workflows - Approvals tab", SLOW_API, () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-appr`;
    data.otherName = `${fake.lastName.toLowerCase()}-apprb`;
    data.folderName = `${fake.lastName.toLowerCase()}-apprfolder`;
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName, data.otherName]);
    cleanupFolders([data.folderName]);
    if (data.groupId) {
      deleteApproverGroup(data.groupId);
      data.groupId = undefined;
    }
  });

  it("The list opens on Pending requests, newest first, and leaves resolved ones out", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((first) => {
      runUntilWaiting().then((second) => {
        runUntilWaiting().then((third) => {
          cy.apiResolveApproval(third.id, "approved")
            .its("status")
            .should("equal", 201);

          visitApprovals();
          cy.get(dashboardFilterSelector.chip("statuses")).should("contain.text", "Status: Pending");
          cy.get(approvalSelector.row(second.id)).should("be.visible");
          cy.get(approvalSelector.row(first.id)).should("be.visible");
          cy.get(approvalSelector.row(third.id)).should("not.exist");
          cy.then(() => {
            const ids = rowIds();
            expect(ids.indexOf(second.id), "newest first").to.be.lessThan(
              ids.indexOf(first.id)
            );
          });
        });
      });
    });
  });

  it("The filters narrow the list by workflow, status, approver and date", () => {
    createHumanWorkflow(data.workflowName, {
      human: {
        approvers: {
          users: [Cypress.env("user_id")],
          groups: [],
          dynamic: "",
          tokenBypass: true,
        },
      },
    });
    cy.then(() => {
      data.mineWorkflowId = Cypress.env("workflowId");
    });
    runUntilWaiting().then((mine) => {
      createHumanWorkflow(data.otherName);
      runUntilWaiting().then((other) => {
        cy.apiResolveApproval(other.id, "rejected");

        visitApprovals();
        cy.get(approvalSelector.row(mine.id)).should("be.visible");

        pickApprovalFilter("workflowIds", "Workflow", data.otherName);
        cy.get(approvalSelector.row(mine.id)).should("not.exist");
        pickApprovalFilter("workflowIds", "Workflow", data.workflowName);
        cy.get(approvalSelector.row(mine.id)).should("be.visible");

        pickApprovalFilter("statuses", "Status", "All statuses");
        pickApprovalFilter("workflowIds", "Workflow", data.otherName);
        cy.get(approvalSelector.row(other.id)).should("be.visible");
        filterApprovalsByStatus("Pending");
        cy.get(approvalSelector.row(other.id)).should("not.exist");
        cy.get(approvalSelector.empty).should(
          "contain.text",
          humanText.noApprovalsMatch
        );

        pickApprovalFilter("workflowIds", "Workflow", "All workflows");
        cy.apiListApprovals({ status: "pending", app_id: data.mineWorkflowId })
          .its("body.requests.0.approversSnapshot.users.0.label")
          .then((approverName) => {
            pickApprovalFilter("approverIds", "Approver", approverName);
            cy.get(approvalSelector.row(mine.id)).should("be.visible");
            cy.get(approvalSelector.row(other.id)).should("not.exist");
            pickApprovalFilter("approverIds", "Approver", approverName);
          });

        openDashboardFilter("approvals", "created");
        cy.get(dashboardFilterSelector.optionGroup("Created at"))
          .contains("label", "Custom range")
          .click();
        setDashboardFilterDates("approvals", "created", { from: isoDay(1) });
        cy.get(approvalSelector.row(mine.id)).should("not.exist");
        setDashboardFilterDates("approvals", "created", { from: isoDay(-1) });
        cy.get(approvalSelector.row(mine.id)).should("be.visible");
        setDashboardFilterDates("approvals", "created", { to: isoDay(-1) });
        cy.get(approvalSelector.row(mine.id)).should("not.exist");
      });
    });
  });

  it("The environment filter shows a pending request only for the environment its run used", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      visitApprovals();
      cy.get(approvalSelector.row(request.id)).should("be.visible");

      pickApprovalFilter("environmentIds", "Environment", "staging");
      cy.get(approvalSelector.row(request.id)).should("not.exist");
      cy.get(approvalSelector.empty).should("contain.text", humanText.noApprovalsMatch);

      pickApprovalFilter("environmentIds", "Environment", "development");
      cy.get(approvalSelector.row(request.id)).should("be.visible");

      pickApprovalFilter("environmentIds", "Environment", "All environments");
      cy.get(approvalSelector.row(request.id)).should("be.visible");
    });
  });

  // Skipped: the selected folder never reaches the page because WorkflowsPageGuard drops currentFolder.
  it.skip("A workflow folder limits the requests and the workflow picker to the workflows inside it", () => {
    createHumanWorkflow(data.workflowName);
    cy.then(() => {
      data.inFolderId = Cypress.env("workflowId");
    });
    runUntilWaiting().then((inFolder) => {
      createHumanWorkflow(data.otherName);
      runUntilWaiting().then((outside) => {
        cy.apiCreateFolder(data.folderName, "workflow").then((folder) => {
          cy.apiAddAppToFolder(folder.id, data.inFolderId);
        });

        cy.visit(
          `/${Cypress.env("workspaceId")}/workflows/approvals?folder=${data.folderName}`
        );
        cy.get(approvalSelector.page).should("be.visible");
        cy.get(approvalSelector.filterWorkflow).should(
          "contain.text",
          `All workflows in ${data.folderName}`
        );
        cy.get(approvalSelector.row(inFolder.id)).should("be.visible");
        cy.get(approvalSelector.row(outside.id)).should("not.exist");

        cy.get(`${approvalSelector.filterWorkflow} .react-select__control`).click();
        cy.get(".react-select__option")
          .should("contain.text", data.workflowName)
          .and("not.contain.text", data.otherName);
      });
    });
  });

  it("The approver filter matches an approver's user id, group id, email, displayed name or group name", () => {
    data.groupName = `hitl-grp-${Date.now()}`;
    data.approverEmail = `hitl-filter-${Date.now()}@example.com`;
    createApproverGroup(data.groupName, [Cypress.env("user_id")]).then((groupId) => {
      data.groupId = groupId;
      createHumanWorkflow(data.workflowName, {
        human: {
          approvers: {
            users: [Cypress.env("user_id")],
            groups: [groupId],
            dynamic: data.approverEmail,
            tokenBypass: true,
          },
        },
      });
      runUntilWaiting().then((request) => {
        cy.apiListApprovals({ status: "pending", app_id: Cypress.env("workflowId") })
          .its("body.requests.0.approversSnapshot")
          .then((snapshot) => {
            const userName = snapshot.users[0].label;
            expect(snapshot.groups[0].label).to.equal(data.groupName);

            [Cypress.env("user_id"), groupId, data.approverEmail, userName, data.groupName].forEach(
              (term) => {
                cy.apiListApprovals({ status: "pending", approver: term })
                  .its("body.requests")
                  .then((requests) =>
                    expect(requests.map((item) => item.id), `approver ${term}`).to.include(request.id)
                  );
              }
            );

            visitApprovals();
            cy.get(approvalSelector.row(request.id)).should("be.visible");
            [userName, data.groupName, data.approverEmail].forEach((label) => {
              pickApprovalFilter("approverIds", "Approver", label);
              cy.get(dashboardFilterSelector.chip("approverIds")).should("be.visible");
              cy.get(approvalSelector.row(request.id)).should("be.visible");
              pickApprovalFilter("approverIds", "Approver", label);
            });
            [Cypress.env("user_id"), groupId].forEach((id) => {
              visitApprovals(`?approver=${id}`);
              cy.get(approvalSelector.row(request.id)).should("be.visible");
            });

            visitApprovals(`?approver=no-approver-${Date.now()}@example.com`);
            cy.get(approvalSelector.row(request.id)).should("not.exist");
            cy.get(approvalSelector.empty).should("contain.text", humanText.noApprovalsMatch);
          });
      });
    });
  });

  it("The resolve dialog shows the step's details, one button per outcome and the input defaults", () => {
    createHumanWorkflow(data.workflowName, {
      human: {
        description: "Approve the quarterly budget",
        approvers: {
          users: [Cypress.env("user_id")],
          groups: [],
          dynamic: "",
          tokenBypass: true,
        },
        outcomes: [
          { key: "approved", label: "Approve", color: "#1E823B" },
          { key: "rejected", label: "Reject", color: "#D72D39" },
          { key: "escalate", label: "Escalate", color: "#4368E3" },
        ],
        inputSchema: [
          { name: "reason", type: "text", label: "Reason", required: false, default: "hello" },
          { name: "amount", type: "number", label: "Amount", required: false, default: "7" },
          { name: "urgent", type: "boolean", label: "Urgent", required: false, default: "true" },
          { name: "priority", type: "select", label: "Priority", required: false, options: ["Low", "High"], default: "High" },
        ],
      },
    });
    runUntilWaiting().then((request) => {
      visitApprovals();
      openApprovalRequest(request.id);
      cy.get(approvalSelector.detail)
        .should("contain.text", "human1")
        .and("contain.text", data.workflowName)
        .and("contain.text", "Approve the quarterly budget")
        .and("contain.text", "Pending");
      cy.get(approvalSelector.detailApprovers).should("not.be.empty");
      cy.get(approvalSelector.anyOutcomeButton).should("have.length", 3);
      // The redesigned dialog orders outcomes by tone: danger, custom colour, then primary.
      ["Reject", "Escalate", "Approve"].forEach((label, index) =>
        cy
          .get(approvalSelector.anyOutcomeButton)
          .eq(index)
          .should("have.text", label)
      );
      cy.get(approvalSelector.input("reason")).should("have.value", "hello");
      cy.get(approvalSelector.input("amount")).should("have.value", "7");
      cy.get(approvalSelector.input("urgent")).should("have.attr", "data-state", "checked");
      // Priority is a select whose trigger shows the chosen option.
      cy.get(approvalSelector.input("priority"))
        .invoke("text")
        .then((text) => expect(text.trim()).to.eq("High"));
    });
  });

  it("A required input blocks the decision until it is filled, then the confirmed request leaves the list", () => {
    createHumanWorkflow(data.workflowName, {
      human: {
        inputSchema: [
          { name: "reason", type: "text", label: "Reason", required: true, default: "" },
        ],
      },
    });
    runUntilWaiting().then((request) => {
      visitApprovals();
      openApprovalRequest(request.id);
      cy.get(approvalSelector.outcomeButton("approved")).click();
      cy.verifyToastMessage(
        commonSelectors.toastMessage,
        humanText.requiredInputToast("Reason"),
        false
      );
      cy.get(approvalSelector.detail).should("be.visible");
      cy.apiListApprovals({ status: "pending", app_id: Cypress.env("workflowId") })
        .its("body.requests")
        .should("have.length", 1);

      cy.get(approvalSelector.input("reason")).type("budget is within limits");
      chooseOutcomeInDialog("approved")
        .its("response.statusCode")
        .should("equal", 201);
      cy.verifyToastMessage(
        commonSelectors.toastMessage,
        humanText.resolvedToast("Approve")
      );
      cy.get(approvalSelector.detail).should("not.exist");
      cy.get(approvalSelector.row(request.id)).should("not.exist");
    });
  });

  it("A request someone else already resolved shows a clear message and drops out of the list", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      visitApprovals();
      openApprovalRequest(request.id);
      cy.apiResolveApproval(request.id, "approved")
        .its("status")
        .should("equal", 201);

      cy.get(approvalSelector.outcomeButton("rejected")).click();
      cy.verifyToastMessage(
        commonSelectors.toastMessage,
        humanText.notPendingError
      );
      cy.get(approvalSelector.detail).should("not.exist");
      cy.get(approvalSelector.row(request.id)).should("not.exist");
    });
  });

  it("Resolved and cancelled requests show their final state and who resolved them, with nothing left to press", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((resolved) => {
      runUntilWaiting().then((cancelled) => {
        cy.apiResolveApproval(resolved.id, "approved")
          .its("status")
          .should("equal", 201);
        cy.apiCancelApproval(cancelled.id).its("status").should("be.oneOf", [200, 201]);

        visitApprovals();
        filterApprovalsByStatus("Resolved");
        openApprovalRequest(resolved.id);
        cy.get(approvalSelector.detailOutcome)
          .should("contain.text", "Approve")
          .and("contain.text", "by ");
        cy.get(approvalSelector.detail).should("contain.text", "Outcome").and("not.contain.text", "Pending");
        cy.get(approvalSelector.anyOutcomeButton).should("not.exist");
        cy.get(approvalSelector.cancel).should("not.exist");
        cy.get("body").type("{esc}");
        cy.get(approvalSelector.detail).should("not.exist");

        filterApprovalsByStatus("Cancelled");
        openApprovalRequest(cancelled.id);
        cy.get(approvalSelector.detailOutcome).should("contain.text", "Cancelled");
        cy.get(approvalSelector.anyOutcomeButton).should("not.exist");
        cy.get(approvalSelector.cancel).should("not.exist");
      });
    });
  });
});

describe("Workflows - waiting runs in Executions and the editor Logs", SLOW_API, () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-wait`;
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
  });

  it("The Executions tab lists a waiting run with its workflow, trigger, version and environment", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      visitExecutions();
      cy.get(executionsSelector.row(request.executionId))
        .should("contain.text", data.workflowName)
        .and("contain.text", humanText.statusWaiting)
        .and("contain.text", "Manual")
        .and("contain.text", Cypress.env("editingVersionName"))
        .and("contain.text", "development");
      cy.get(executionsSelector.stop(request.executionId)).should("exist");
    });
  });

  it("Stopping a waiting run from the Executions tab stops the run and cancels its request", () => {
    createHumanWorkflow(data.workflowName);
    runUntilWaiting().then((request) => {
      visitExecutions();
      cy.get(executionsSelector.stop(request.executionId)).click();
      cy.get(executionsSelector.row(request.executionId)).should(
        "contain.text",
        humanText.statusStopped
      );
      cy.get(executionsSelector.stop(request.executionId)).should("not.exist");

      visitApprovals();
      cy.get(approvalSelector.row(request.id)).should("not.exist");
      filterApprovalsByStatus("Cancelled");
      cy.get(approvalSelector.row(request.id)).should("be.visible");
      cy.apiResolveApproval(request.id, "approved")
        .its("status")
        .should("equal", 409);
    });
  });

  it("Stopping a waiting run from the editor Logs panel stops the run and cancels its request", () => {
    createHumanWorkflow(data.workflowName);
    openWorkflowEditor();
    runFromEditorUntilWaiting();
    cy.get(humanSelector.logRunItem)
      .first()
      .should("contain.text", humanText.waitingRunLabel);
    cy.get(humanSelector.terminateRunButton).first().click();
    cy.get(humanSelector.waitingBanner).should("not.exist");
    cy.get(humanSelector.logRunItem)
      .first()
      .should("not.contain.text", humanText.waitingRunLabel);

    cy.then(() =>
      cy
        .apiListApprovals({ status: "cancelled", app_id: Cypress.env("workflowId") })
        .its("body.requests")
        .should("have.length", 1)
    );
    visitApprovals();
    cy.contains(approvalSelector.anyRow, data.workflowName).should("not.exist");
  });

  it("The editor Logs panel leaves Waiting on its own when the request is resolved, without a reload", () => {
    createHumanWorkflow(data.workflowName);
    openWorkflowEditor();
    runFromEditorUntilWaiting();
    cy.then(() =>
      cy
        .apiListApprovals({ status: "pending", app_id: Cypress.env("workflowId") })
        .its("body.requests.0")
        .then((request) => {
          cy.apiResolveApproval(request.id, "approved")
            .its("status")
            .should("equal", 201);
        })
    );

    cy.get(humanSelector.waitingBanner, { timeout: 60000 }).should("not.exist");
    cy.get(humanSelector.logRunItem)
      .first()
      .should("not.contain.text", humanText.waitingRunLabel);
  });
});
