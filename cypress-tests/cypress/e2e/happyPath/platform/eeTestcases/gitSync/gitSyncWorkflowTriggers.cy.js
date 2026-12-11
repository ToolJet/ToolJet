import {
  setupGitWorkspace,
  teardownGitWorkspace,
  createAndActivateBranch,
  commitAppFromEditor,
  pullFromDashboard,
  mergeBranchToMaster,
  switchToDefaultBranch,
  gitRequest,
} from "Support/utils/platform/gitSyncSetup";

const data = {};

describe("Git Sync - workflow webhook and schedule through git", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.branch = `gs-wf-${stamp}`;
    data.workflowName = `gs-wf-${stamp}`;
    setupGitWorkspace("gs-wf");
  });

  afterEach(() => {
    teardownGitWorkspace([data.branch]);
  });

  it("should keep the webhook answering and the schedule listed after commit and pull [ATC-01]", () => {
    createAndActivateBranch(data.branch).then((branchId) =>
      gitRequest("POST", "/api/apps", { icon: "sentfast", name: data.workflowName, type: "workflow", branchId }).then((res) => {
        expect(res.status).to.eq(201);
        Cypress.env("workflowId", res.body.id);
        data.workflowId = res.body.id;
      })
    );
    cy.apiFetchWorkflowContext();
    cy.apiSetWorkflowWebhookEnabled(true);
    cy.apiCreateWorkflowSchedule({ type: "interval", details: { frequency: "hour", minutes: 30 } })
      .its("status")
      .should("eq", 201);

    cy.then(() => cy.visit(`/${Cypress.env("workspaceSlug")}/workflows/${data.workflowId}`));
    commitAppFromEditor(`workflow triggers ${data.workflowName}`);
    mergeBranchToMaster(data.branch, `QA workflow triggers ${data.workflowName}`);
    switchToDefaultBranch();
    pullFromDashboard();

    gitRequest("GET", `/api/apps?page=1&folder=&searchKey=${data.workflowName}&type=workflow`).then((res) => {
      const pulled = (res.body?.apps || []).find((wf) => wf.name === data.workflowName);
      expect(pulled, "workflow on the default branch").to.exist;
      data.pulledWorkflowId = pulled.id;
    });
    cy.then(() => cy.apiListWorkflowSchedules(data.pulledWorkflowId)).then((res) => {
      const schedules = res.body?.data || res.body || [];
      expect(schedules.length, "schedules after pull").to.be.at.least(1);
    });
    cy.then(() =>
      cy.apiGetWorkflowToken(data.pulledWorkflowId).then((token) =>
        cy
          .apiTriggerWorkflowWebhook({ idOrName: data.pulledWorkflowId, token })
          .its("status")
          .should("be.within", 200, 201)
      )
    );
  });
});
