import {
  executionsSelector,
  executionsFilterSelector,
  upcomingSelector,
} from "Selectors/platform/workflows";
import { workflowDashboardText } from "Texts/platform/workflows";
import {
  wfStartNode,
  wfResponseNode,
  wfWaitNode,
  wfEdge,
  workflowDefinition,
  cleanupWorkflows,
} from "Support/utils/workflows/workFlows";
import { visitExecutions } from "Support/utils/workflows/workflowApprovals";
import { dashboardRunId, withEmptyWorkspace } from "Support/utils/workflows/workflowDashboard";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  pageLoadTimeout: 120000,
  defaultCommandTimeout: 45000,
};

const RUN = dashboardRunId();
const names = [];

const newWorkflow = (name, nodes, edges) => {
  names.push(name);
  cy.apiCreateWorkflowApp(name);
  cy.apiFetchWorkflowContext();
  cy.apiSaveWorkflowDefinition(workflowDefinition({ nodes, edges }));
  return cy.then(() => ({
    name,
    id: Cypress.env("workflowId"),
    versionId: Cypress.env("editingVersionId"),
  }));
};

const okWorkflow = (name) =>
  newWorkflow(name, [wfStartNode(), wfResponseNode("response", "return 'ok'")], [wfEdge("start", "response")]);

const startRun = (workflow) =>
  cy.apiRunWorkflow({ appVersionId: workflow.versionId }).then((response) => {
    expect(response.status).to.equal(201);
    return response.body.workflowExecution.id;
  });

const everyMinute = (workflow) => {
  cy.then(() => {
    Cypress.env("workflowId", workflow.id);
    Cypress.env("editingVersionId", workflow.versionId);
  });
  return cy
    .apiCreateWorkflowSchedule({
      type: "interval",
      details: { frequency: "minute" },
      name: `${workflow.name}-sched`,
      appVersionId: workflow.versionId,
    })
    .then((response) => {
      expect(response.status).to.equal(201);
      return cy.apiActivateWorkflowSchedule(response.body.id, true);
    });
};

const statusCellOf = (name) =>
  cy.contains(executionsFilterSelector.anyRow, name).find(executionsSelector.cellOf("status"));

describe("Workflows dashboard - Executions tab (Redesign 2.0)", SLOW_API, () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    names.length = 0;
  });

  afterEach(() => {
    cleanupWorkflows(names);
  });

  it("should show Running, Waiting and Failed badges for runs in those states", () => {
    okWorkflow(`${RUN}-running`).then((running) => {
      newWorkflow(
        `${RUN}-waiting`,
        [wfStartNode(), wfWaitNode("wait", 60), wfResponseNode("response", "return 'done'")],
        [wfEdge("start", "wait"), wfEdge("wait", "response")]
      ).then((waiting) => {
        newWorkflow(
          `${RUN}-failing`,
          [wfStartNode(), wfResponseNode("response", "throw new Error('boom')")],
          [wfEdge("start", "response")]
        ).then((failing) => {
          startRun(failing).then((executionId) => cy.apiWaitForExecutionStatus("failure", executionId));
          startRun(waiting);
          // A run finishes before the page can load, so the list and its state poll report this one as still running.
          startRun(running).then((executionId) => {
            cy.intercept("GET", "**/api/workflow_executions/workspace?*", (req) =>
              req.continue((res) => {
                res.body.executions.forEach((execution) => {
                  if (execution.id !== executionId) return;
                  Object.assign(execution, { executed: false, status: null, finishedAt: null, jobState: "active" });
                });
              })
            );
            cy.intercept("POST", "**/api/workflow_executions/workspace/states", (req) =>
              req.continue((res) => {
                res.body[executionId] = { jobState: "active" };
              })
            );
          });
          visitExecutions();
          statusCellOf(running.name).should("contain.text", workflowDashboardText.statusRunning);
          statusCellOf(waiting.name).should("contain.text", workflowDashboardText.statusWaiting);
          statusCellOf(failing.name).should("contain.text", workflowDashboardText.statusFailed);
        });
      });
    });
  });

  it("should show an upcoming-run card with the workflow name, next run and Every minute", () => {
    okWorkflow(`${RUN}-card`).then((workflow) => {
      startRun(workflow).then((executionId) => cy.apiWaitForExecutionStatus("success", executionId));
      everyMinute(workflow);
      visitExecutions(`?workflow=${workflow.id}`);
      cy.get(upcomingSelector.card)
        .should("have.length", 1)
        .and("contain.text", workflow.name)
        .and("contain.text", `· ${workflowDashboardText.everyMinute}`);
    });
  });

  it("should open the Upcoming runs drawer from View all with All N and per-environment counts", () => {
    okWorkflow(`${RUN}-drawer`).then((workflow) => {
      startRun(workflow).then((executionId) => cy.apiWaitForExecutionStatus("success", executionId));
      everyMinute(workflow);
      visitExecutions(`?workflow=${workflow.id}`);
      cy.get(upcomingSelector.viewAll)
        .invoke("text")
        .then((text) => {
          const count = Number(text.match(/View all (\d+) scheduled/)[1]);
          expect(count, "scheduled count").to.be.at.least(1);
          cy.get(upcomingSelector.viewAll).click();
          cy.get(upcomingSelector.sheet)
            .should("be.visible")
            .and("contain.text", workflowDashboardText.upcomingDrawerTitle);
          cy.get(upcomingSelector.environmentToggle("all")).verifyVisibleElement("have.text", `All ${count}`);
          cy.get(upcomingSelector.environmentToggle("development")).then(($toggle) => {
            expect($toggle.text(), "development toggle").to.match(/^development \(\d+\)$/);
            expect(Number($toggle.text().match(/\((\d+)\)/)[1]), "development count").to.be.at.least(1);
            cy.wrap($toggle).click();
          });
          cy.contains(upcomingSelector.row, workflow.name).should("be.visible");
        });
    });
  });

  it("should show No upcoming runs in this environment on the staging tab of the drawer", () => {
    okWorkflow(`${RUN}-staging`).then((workflow) => {
      startRun(workflow).then((executionId) => cy.apiWaitForExecutionStatus("success", executionId));
      everyMinute(workflow);
      visitExecutions(`?workflow=${workflow.id}`);
      cy.get(upcomingSelector.viewAll).click();
      cy.get(upcomingSelector.environmentToggle("staging")).should("have.text", "staging (0)").click();
      cy.get(upcomingSelector.sheetEmpty).verifyVisibleElement("have.text", workflowDashboardText.noUpcomingInEnvironment);
      cy.get(upcomingSelector.row).should("not.exist");
      cy.get("body").type("{esc}");
      cy.get(upcomingSelector.sheet).should("not.exist");
    });
  });

  it("should show Nothing has run yet and no filter toolbar in a workspace without runs", () => {
    withEmptyWorkspace(`${RUN}-norun`, (workspace) => {
      cy.visit(`/${workspace.slug}/workflows/executions`);
      cy.contains(workflowDashboardText.nothingRunTitle).should("be.visible");
      cy.contains(workflowDashboardText.nothingRunDescription).should("be.visible");
      cy.get(executionsFilterSelector.trigger).should("not.exist");
      cy.get(upcomingSelector.panel).should("not.exist");
    });
  });

  it("should truncate a long workflow name in the Name cell and keep the row height", () => {
    // 100 characters: the server's app name limit (MaxLength(100) in the apps DTO).
    const longName = `${RUN}-`.padEnd(100, "W");
    okWorkflow(longName).then((workflow) => {
      startRun(workflow).then((executionId) => cy.apiWaitForExecutionStatus("success", executionId));
      visitExecutions(`?workflow=${workflow.id}`);
      cy.contains(executionsFilterSelector.anyRow, RUN)
        .should("have.css", "height", "40px")
        .find(executionsSelector.cellOf("name"))
        .find("span")
        .filter((_, element) => element.textContent === longName)
        .last()
        .should(($name) => {
          expect($name[0].scrollWidth, "name is cut").to.be.greaterThan($name[0].clientWidth);
        })
        .realHover();
      // The tooltip opens on a real pointer hover; role=tooltip carries the full name.
      cy.get('[role="tooltip"]').should("contain.text", longName);
    });
  });
});
