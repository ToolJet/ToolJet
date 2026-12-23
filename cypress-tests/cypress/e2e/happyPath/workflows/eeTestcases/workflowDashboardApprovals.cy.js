import {
  approvalSelector,
  dashboardFilterSelector,
} from "Selectors/platform/workflows";
import { workflowDashboardText } from "Texts/platform/workflows";
import { cleanupWorkflows } from "Support/utils/workflows/workFlows";
import {
  createHumanWorkflow,
  runUntilWaiting,
  visitApprovals,
  openApprovalRequest,
  toggleDashboardFilterOption,
} from "Support/utils/workflows/workflowApprovals";
import {
  dashboardRunId,
  releaseCurrentWorkflow,
  withEmptyWorkspace,
  visitWorkflowsList,
} from "Support/utils/workflows/workflowDashboard";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  pageLoadTimeout: 120000,
  defaultCommandTimeout: 45000,
};

const RUN = dashboardRunId();
const names = [];
const newName = (label) => {
  const name = `${RUN}-${label}`;
  names.push(name);
  return name;
};

const formatted = (iso) => new Date(iso).toLocaleString();

describe("Workflows dashboard - Workflows tab and Approvals (Redesign 2.0)", SLOW_API, () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    names.length = 0;
  });

  afterEach(() => {
    cleanupWorkflows(names);
  });

  it("should show the Workflows tab columns with the released version for a released workflow", () => {
    const released = newName("released");
    const draft = newName("draft");
    createHumanWorkflow(released);
    releaseCurrentWorkflow();
    createHumanWorkflow(draft);

    visitWorkflowsList();
    cy.get('[role="columnheader"]').then(($headers) => {
      const all = $headers.toArray().map((header) => header.innerText.trim());
      expect(all.filter(Boolean)).to.deep.equal(workflowDashboardText.workflowsColumns);
      const releasedIndex = all.indexOf("Released version");
      // The row-selection checkbox cell has no column header, so it is left out of the column count.
      const releasedCell = (name) =>
        cy
          .contains('[role="row"]', name)
          .find('[role="gridcell"]')
          .not(':has([role="checkbox"])')
          .should("have.length", all.length)
          .eq(releasedIndex);
      cy.then(() => Cypress.env("releasedVersionName")).then((versionName) => {
        releasedCell(released).should("have.text", versionName);
      });
      releasedCell(draft).should("have.text", workflowDashboardText.notReleased);
    });
  });

  it("should show Create your first workflow in a workspace with no workflows", () => {
    withEmptyWorkspace(`${RUN}-wfempty`, (workspace) => {
      cy.visit(`/${workspace.slug}/workflows`);
      cy.contains(workflowDashboardText.workflowsEmptyTitle).should("be.visible");
      cy.contains(workflowDashboardText.workflowsEmptyDescriptionStart).should("be.visible");
      cy.contains(workflowDashboardText.workflowsEmptyDescriptionEnd).should("be.visible");
      cy.get('[data-cy="dashboard-no-apps"] [data-cy="add-new-blank-app"]')
        .should("contain.text", workflowDashboardText.addNewWorkflow)
        .and("be.enabled")
        .click();
      cy.get('[role="dialog"]').should("be.visible");
      cy.get("body").type("{esc}");
    });
  });

  it("should add a chip per applied filter and remove only the filter whose chip is closed", () => {
    const first = newName("chip1");
    const second = newName("chip2");
    createHumanWorkflow(first);
    runUntilWaiting().then((firstRequest) => {
      createHumanWorkflow(second);
      runUntilWaiting().then((secondRequest) => {
        visitApprovals();
        cy.get(dashboardFilterSelector.anyChip).should("have.length", 1);
        cy.get(dashboardFilterSelector.chip("statuses")).should("contain.text", "Status: Pending");

        toggleDashboardFilterOption("approvals", "workflowIds", "Workflow", first);
        cy.get(dashboardFilterSelector.chip("workflowIds")).should("contain.text", `Workflow: ${first}`);
        cy.get(approvalSelector.row(firstRequest.id)).should("be.visible");
        cy.get(approvalSelector.row(secondRequest.id)).should("not.exist");

        toggleDashboardFilterOption("approvals", "environmentIds", "Environment", "development");
        cy.get(dashboardFilterSelector.chip("environmentIds")).should("contain.text", "Environment: development");
        cy.get(dashboardFilterSelector.anyChip).should("have.length", 3);

        cy.get(dashboardFilterSelector.chipRemove("workflowIds")).click();
        cy.get(dashboardFilterSelector.anyChip).should("have.length", 2);
        cy.get(dashboardFilterSelector.chip("workflowIds")).should("not.exist");
        cy.location("search").should("not.include", "workflow=");
        cy.get(approvalSelector.row(firstRequest.id)).should("be.visible");
        cy.get(approvalSelector.row(secondRequest.id)).should("be.visible");
      });
    });
  });

  it("should remove every chip and list every status after Clear all filters", () => {
    const workflow = newName("clear");
    createHumanWorkflow(workflow);
    runUntilWaiting().then((resolved) => {
      cy.apiResolveApproval(resolved.id, "approved").its("status").should("equal", 201);
      runUntilWaiting().then((pending) => {
        visitApprovals();
        toggleDashboardFilterOption("approvals", "workflowIds", "Workflow", workflow);
        cy.get(approvalSelector.row(pending.id)).should("be.visible");
        cy.get(approvalSelector.row(resolved.id)).should("not.exist");

        cy.get(dashboardFilterSelector.clearAll).click();
        cy.get(dashboardFilterSelector.chips).should("not.exist");
        cy.location("search").should("include", "status=all").and("not.include", "workflow=");
        cy.get(approvalSelector.row(pending.id)).should("be.visible");
        cy.get(approvalSelector.row(resolved.id)).should("be.visible");
      });
    });
  });

  it("should show Environment, Raised, Due by and Approver in the approval request dialog", () => {
    const workflow = newName("detail");
    createHumanWorkflow(workflow, {
      human: {
        approvers: { users: [Cypress.env("user_id")], groups: [], dynamic: "", tokenBypass: true },
        timeout: { enabled: true, durationSeconds: 86400, onExpire: "fail", timeoutOutcome: "" },
      },
    });
    runUntilWaiting().then((request) => {
      cy.apiListApprovals({ status: "pending", app_id: Cypress.env("workflowId") })
        .its("body.requests.0")
        .then((listed) => {
          visitApprovals();
          openApprovalRequest(request.id);
          cy.get(approvalSelector.detail)
            .should("contain.text", "Approval request")
            .and("contain.text", "Pending")
            .and("contain.text", `${workflow} · step human1`);
          const detailRow = (label) => cy.get(approvalSelector.detailValue(label));
          detailRow("Environment").should("have.text", "development");
          detailRow("Raised").should("have.text", formatted(listed.createdAt));
          expect(listed.expiresAt, "deadline set").to.be.ok;
          detailRow("Due by").should("have.text", formatted(listed.expiresAt));
          detailRow("Approver").should("contain.text", listed.approversSnapshot.users[0].label);
        });
    });
  });

  it("should show no comment field in the approval request dialog when the step defines no inputs", () => {
    // The dialog renders only the inputs the Human step defines; it has no fixed comment field.
    const workflow = newName("nocomment");
    createHumanWorkflow(workflow);
    runUntilWaiting().then((request) => {
      visitApprovals();
      openApprovalRequest(request.id);
      cy.get(approvalSelector.detail).should("contain.text", "Approval request");
      cy.get(approvalSelector.detail).find("textarea").should("not.exist");
      cy.get(approvalSelector.input("comment")).should("not.exist");
    });
  });

  it("should show a comment field in the approval request dialog when the step defines it as an input", () => {
    const workflow = newName("comment");
    createHumanWorkflow(workflow, {
      human: {
        inputSchema: [{ name: "comment", type: "text", label: "Comment", required: false, default: "" }],
      },
    });
    runUntilWaiting().then((request) => {
      visitApprovals();
      openApprovalRequest(request.id);
      cy.get(approvalSelector.detail).should("contain.text", "Comment");
      cy.get(approvalSelector.input("comment")).should("be.visible").type("looks good");
      cy.get(approvalSelector.input("comment")).should("have.value", "looks good");
    });
  });

  it("should show skeleton rows while the approvals list is loading", () => {
    cy.intercept("GET", "/api/workflow-approvals*", (req) => {
      req.on("response", (res) => {
        res.setDelay(3000);
      });
    }).as("slowApprovals");
    cy.visit(`/${Cypress.env("workspaceId")}/workflows/approvals`);
    cy.get(approvalSelector.table).should("have.attr", "aria-busy", "true");
    cy.get(approvalSelector.empty).should("not.exist");
    cy.wait("@slowApprovals");
    cy.get("body").should(($body) => {
      expect($body.find(`${approvalSelector.table}[aria-busy="true"]`).length, "loading done").to.equal(0);
    });
  });
});
