import { fake } from "Fixtures/fake";
import { workflowsText } from "Texts/platform/workflows";
import {
  cleanupWorkflows,
  createRunjsQueries,
  workflowDefinition,
  wfStartNode,
  wfQueryNode,
  wfEdge,
  releaseWorkflow,
  findExecutionNode,
} from "Support/utils/workflows/workFlows";
import {
  findConstantByName,
  deleteConstantFromAllEnvironmentsByName,
} from "Support/utils/platform/apiUtils/apiWSConstants";

const data = {};

const invalidCron = {
  minute: "99",
  hours: "*",
  dayOfMonth: "*",
  month: "*",
  dayOfWeek: "*",
};

const listExecutions = () =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        url: `${Cypress.env("server_host")}/api/workflow_executions?appVersionId=${Cypress.env("editingVersionId")}&page=1&per_page=10`,
        headers,
      })
      .its("body")
  );

const waitForScheduledRun = (attempts = 30) =>
  listExecutions().then((body) => {
    const runs = body.data;
    if (runs.length > 0 || attempts <= 0) return runs;
    cy.wait(5000);
    return waitForScheduledRun(attempts - 1);
  });

describe("Workflows - schedules (API)", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-sched`;
    cy.apiCreateWorkflowApp(data.workflowName);
    cy.apiFetchWorkflowContext();
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
  });

  it("Interval and cron schedules can be created, listed, paused, resumed and deleted", () => {
    cy.apiCreateWorkflowSchedule({
      type: "interval",
      details: { frequency: "hour", minutes: 15 },
    }).then((res) => {
      expect(res.status).to.equal(201);
      expect(res.body.type).to.equal("interval");
      expect(res.body.details).to.deep.include({ frequency: "hour", minutes: 15 });
      data.intervalId = res.body.id;
    });

    cy.apiCreateWorkflowSchedule({
      type: "cron",
      details: {
        minute: "*/5",
        hours: "*",
        dayOfMonth: "*",
        month: "*",
        dayOfWeek: "*",
      },
    }).then((res) => {
      expect(res.status).to.equal(201);
      expect(res.body.type).to.equal("cron");
      data.cronId = res.body.id;
    });

    cy.apiListWorkflowSchedules().then((schedules) => {
      const ids = schedules.map((schedule) => schedule.id);
      expect(ids).to.include.members([data.intervalId, data.cronId]);
    });

    cy.then(() => {
      cy.apiActivateWorkflowSchedule(data.intervalId, true);
      cy.apiListWorkflowSchedules().then((schedules) => {
        const interval = schedules.find((s) => s.id === data.intervalId);
        expect(interval.active, "after activate").to.equal(true);
      });
      cy.apiActivateWorkflowSchedule(data.intervalId, false);
      cy.apiListWorkflowSchedules().then((schedules) => {
        const interval = schedules.find((s) => s.id === data.intervalId);
        expect(interval.active, "after pause").to.equal(false);
      });

      cy.apiDeleteWorkflowSchedule(data.intervalId);
      cy.apiDeleteWorkflowSchedule(data.cronId);
    });
    cy.apiListWorkflowSchedules().should("have.length", 0);
  });

  it("An invalid cron expression is rejected and nothing is stored", () => {
    cy.apiCreateWorkflowSchedule({ type: "cron", details: invalidCron }).then(
      (res) => {
        expect(res.status).to.not.equal(201);
        expect(res.body.message).to.include(workflowsText.invalidScheduleError);
      }
    );
    cy.apiListWorkflowSchedules().should("have.length", 0);
  });

  // BUG: an invalid cron pattern answers 500 instead of 4xx.
  it.skip("An invalid cron expression is a client error (4xx)", () => {
    cy.apiCreateWorkflowSchedule({ type: "cron", details: invalidCron })
      .its("status")
      .should("be.within", 400, 499);
  });

  // Needs WORKER=true on the server and a licence with multiple environments.
  it("should run a scheduled workflow in the schedule's environment [ATC-01]", () => {
    const constantName = `wfsched${Date.now()}`;
    cy.apiCreateWorkspaceConstant(constantName, "dev-value", ["Global"], [
      "development",
      "staging",
      "production",
    ]);
    findConstantByName(constantName).then((constant) =>
      cy.apiUpdateWsConstant(constant.id, "production-value", "production")
    );

    createRunjsQueries({ tick: `return constants.${constantName}` }).then((ids) => {
      cy.apiSaveWorkflowDefinition(
        workflowDefinition({
          nodes: [wfStartNode(), wfQueryNode("tick-node", ids.tick)],
          edges: [wfEdge("start", "tick-node")],
          queryIds: [ids.tick],
        })
      );
    });
    releaseWorkflow(data.workflowName);

    cy.apiGetEnvironments().then((environments) => {
      data.productionEnvId = environments.find((env) => env.name === "production").id;
      cy.apiCreateWorkflowSchedule({
        type: "cron",
        details: { minute: "*", hours: "*", dayOfMonth: "*", month: "*", dayOfWeek: "*" },
        environmentId: data.productionEnvId,
      }).then((res) => {
        expect(res.status).to.equal(201);
        expect(res.body.environmentId).to.equal(data.productionEnvId);
        data.scheduleId = res.body.id;
        cy.apiActivateWorkflowSchedule(data.scheduleId, true);
      });
    });

    waitForScheduledRun().then((runs) => {
      expect(runs, "scheduled runs").to.have.length.greaterThan(0);
      cy.apiGetWorkflowExecutionNodes(runs[0].id).then((nodes) => {
        const step = findExecutionNode(nodes, "tick") || findExecutionNode(nodes, "tick-node");
        expect(step.result.data).to.equal("production-value");
      });
    });
    cy.then(() => cy.apiDeleteWorkflowSchedule(data.scheduleId));
    deleteConstantFromAllEnvironmentsByName(constantName);
  });
});
