import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  wfStartNode,
  wfQueryNode,
  wfResponseNode,
  wfEdge,
  workflowDefinition,
  createRunjsQueries,
  cleanupWorkflows,
} from "Support/utils/workflows/workFlows";

// Basic plan terms: 500 runs a day and 10000 a month per workspace.
const dailyLimit = 500;
const monthlyLimit = 10000;
const dailyMessage = "Maximum daily limit for workflow execution has reached for this workspace";
const monthlyMessage = "Maximum monthly limit for workflow execution has reached for this workspace";
const data = {};

const runSql = (sql) => cy.task("dbConnection", { dbconfig: Cypress.env("app_db"), sql });

const seedRuns = (count, createdAt) =>
  runSql(
    `INSERT INTO workflow_executions (app_version_id, executed, status, created_at, updated_at)
     SELECT '${Cypress.env("editingVersionId")}', true, 'success', ${createdAt}, ${createdAt}
     FROM generate_series(1, ${count});`
  );

const expectEditorRunRefused = (message) => {
  cy.intercept("POST", "/api/workflow_executions/*/trigger").as("editorRun");
  cy.openWorkflow();
  cy.get(workflowSelector.workflowRunButton).should("not.be.disabled").click();
  cy.wait("@editorRun").then(({ response }) => {
    expect(response.statusCode).to.eq(451);
    expect(response.body.message).to.eq(message);
  });
  cy.get(commonSelectors.toastMessage).should("contain.text", message);
};

const expectApiRunRefused = (message) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/workflow_executions`,
        headers,
        body: {
          appVersionId: Cypress.env("editingVersionId"),
          environmentId: Cypress.env("environmentId"),
          executeUsing: "version",
          params: {},
        },
        failOnStatusCode: false,
      })
      .then((res) => {
        expect(res.status).to.eq(451);
        expect(res.body.message).to.eq(message);
      })
  );

describe("License - workflow run limits", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-runlimit-${Date.now()}`;
    cy.apiCreateWorkflowApp(data.workflowName);
    cy.apiFetchWorkflowContext();
    createRunjsQueries({ pong: "return 'pong'" }).then((ids) => {
      cy.apiSaveWorkflowDefinition(
        workflowDefinition({
          nodes: [wfStartNode(), wfQueryNode("pong-node", ids.pong), wfResponseNode("response", "return pong.data")],
          edges: [wfEdge("start", "pong-node"), wfEdge("pong-node", "response", "success")],
          queryIds: [ids.pong],
        })
      );
    });
  });

  afterEach(() => {
    cy.then(() => runSql(`DELETE FROM workflow_executions WHERE app_version_id='${Cypress.env("editingVersionId")}';`));
    cleanupWorkflows([data.workflowName]);
  });

  it("should refuse a run at the daily limit with 451 and show the limit message in the editor [ATC-01]", () => {
    cy.then(() => seedRuns(dailyLimit, "now()"));
    expectApiRunRefused(dailyMessage);
    expectEditorRunRefused(dailyMessage);
  });

  it("should refuse a run at the monthly limit with 451 and show the limit message in the editor [ATC-02]", function () {
    runSql("SELECT extract(day FROM current_date)::int AS day;").then((resp) => {
      // On the 1st every seeded run is also today's, so the daily limit answers first.
      if (resp.rows[0].day === 1) this.skip();
    });
    cy.then(() => seedRuns(monthlyLimit, "date_trunc('month', current_date)"));
    expectApiRunRefused(monthlyMessage);
    expectEditorRunRefused(monthlyMessage);
  });

  it("should refuse a webhook trigger at the daily limit with 451 [ATC-03]", () => {
    cy.apiGetWorkflowToken().then((token) => {
      data.token = token;
    });
    cy.apiSetWorkflowWebhookEnabled(true);
    cy.then(() => seedRuns(dailyLimit, "now()"));
    cy.then(() =>
      cy
        .apiTriggerWorkflowWebhook({
          token: data.token,
          qs: { version: Cypress.env("editingVersionName"), environment: "development" },
        })
        .then((res) => {
          expect(res.status).to.eq(451);
          expect(res.body.message).to.eq(dailyMessage);
        })
    );
  });
});
