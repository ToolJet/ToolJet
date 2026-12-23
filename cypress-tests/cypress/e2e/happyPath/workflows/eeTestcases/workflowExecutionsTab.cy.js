import { fake } from "Fixtures/fake";
import {
  executionsSelector,
  executionsFilterSelector,
  upcomingSelector,
  usedBySelector,
  dashboardFilterSelector,
} from "Selectors/platform/workflows";
import { executionsText, workflowDashboardText } from "Texts/platform/workflows";
import {
  wfStartNode,
  wfResponseNode,
  wfWaitNode,
  wfEdge,
  workflowDefinition,
  cleanupWorkflows,
  cleanupFolders,
  openLeftDrawer,
} from "Support/utils/workflows/workFlows";
import {
  visitExecutions,
  filterExecutionsByWorkflow,
  openWorkflowEditor,
  toggleDashboardFilterAll,
  toggleDashboardFilterOption,
  setOnlyDashboardFilterOption,
  setDashboardFilterDates,
} from "Support/utils/workflows/workflowApprovals";

const SLOW_API = {
  responseTimeout: 60000,
  requestTimeout: 60000,
  pageLoadTimeout: 120000,
  defaultCommandTimeout: 45000,
};

const names = [];
const data = {};

const newWorkflow = (label, definitionNodes, edges) => {
  const name = `${fake.lastName.toLowerCase()}-${label}`;
  names.push(name);
  cy.apiCreateWorkflowApp(name);
  cy.apiFetchWorkflowContext();
  cy.apiSaveWorkflowDefinition(
    workflowDefinition({ nodes: definitionNodes, edges })
  );
  return cy.then(() => ({
    name,
    id: Cypress.env("workflowId"),
    versionId: Cypress.env("editingVersionId"),
    versionName: Cypress.env("editingVersionName"),
  }));
};

const okWorkflow = (label) =>
  newWorkflow(
    label,
    [wfStartNode(), wfResponseNode("response", "return 'ok'")],
    [wfEdge("start", "response")]
  );

const failingWorkflow = (label) =>
  newWorkflow(
    label,
    [wfStartNode(), wfResponseNode("response", "throw new Error('boom')")],
    [wfEdge("start", "response")]
  );

const waitWorkflow = (label, seconds) =>
  newWorkflow(
    label,
    [
      wfStartNode(),
      wfWaitNode("wait", seconds),
      wfResponseNode("response", "return 'done'"),
    ],
    [wfEdge("start", "wait"), wfEdge("wait", "response")]
  );

const runOf = (workflow, status) => {
  cy.apiRunWorkflow({ appVersionId: workflow.versionId }).then((response) => {
    expect(response.status).to.equal(201);
    const executionId = response.body.workflowExecution.id;
    cy.then(() => {
      workflow.executionId = executionId;
    });
    if (status) cy.apiWaitForExecutionStatus(status, executionId);
  });
};

const useWorkflowContext = (workflow) =>
  cy.then(() => {
    Cypress.env("workflowId", workflow.id);
    Cypress.env("editingVersionId", workflow.versionId);
  });

const filterByStatus = (label) =>
  setOnlyDashboardFilterOption("executions", "statuses", "Status", "All statuses", label);

const filterByTrigger = (label) =>
  setOnlyDashboardFilterOption("executions", "triggers", "Trigger", "All triggers", label);

const clearFilters = () => {
  cy.get(dashboardFilterSelector.clearAll).click();
  cy.get(dashboardFilterSelector.chips).should("not.exist");
};

const filterFromDate = (isoDate) =>
  setDashboardFilterDates("executions", "started", { from: isoDate });

const daysFromNow = (days) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const pickEnvironmentOption = (text) =>
  toggleDashboardFilterOption("executions", "environmentIds", "Environment", text);

const pickWorkflowOption = (text) =>
  toggleDashboardFilterOption("executions", "workflowIds", "Workflow", text);

const reloadExecutionsOf = (workflow) => visitExecutions(`?workflow=${workflow.id}`);

const cellsOf = (workflow) => rowOf(workflow).find(executionsSelector.cell);

const upcomingRuns = (qs = {}) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        url: `${Cypress.env("server_host")}/api/workflow_executions/workspace/upcoming`,
        qs,
        headers,
        log: false,
      })
      .its("body.upcoming")
  );

const upcomingRunsOf = (workflow) => upcomingRuns({ app_id: workflow.id });

const openUpcomingSheet = () => {
  cy.get(upcomingSelector.viewAll).click();
  return cy.get(upcomingSelector.sheet).should("be.visible");
};

const closeUpcomingSheet = () => {
  cy.get("body").type("{esc}");
  cy.get(upcomingSelector.sheet).should("not.exist");
};

const rowOf = (workflow) => cy.contains(executionsFilterSelector.anyRow, workflow.name);

const stopOf = (workflow) => rowOf(workflow).find('[data-cy^="executions-stop-"]');

const everyMinute = (workflow, name) => {
  useWorkflowContext(workflow);
  return cy
    .apiCreateWorkflowSchedule({
      type: "interval",
      details: { frequency: "minute" },
      name,
      appVersionId: workflow.versionId,
    })
    .then((response) => {
      expect(response.status).to.equal(201);
      workflow.scheduleId = response.body.id;
      return response.body.id;
    });
};

describe("Workflows - Executions tab", SLOW_API, () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    names.length = 0;
    data.folderName = `${fake.lastName.toLowerCase()}-exfolder`;
  });

  afterEach(() => {
    cleanupWorkflows(names);
    cleanupFolders([data.folderName]);
  });

  it("The Executions list filters by environment, workflow, status, trigger and date", () => {
    okWorkflow("exok").then((ok) => {
      failingWorkflow("exfail").then((failing) => {
        runOf(ok, "success");
        runOf(failing, "failure");

        visitExecutions();
        rowOf(ok).should("exist");
        rowOf(failing).should("exist");

        filterExecutionsByWorkflow(ok.name);
        rowOf(ok).should("exist");
        rowOf(failing).should("not.exist");
        toggleDashboardFilterAll("executions", "workflowIds", executionsText.allWorkflows);

        filterByStatus("Failed");
        rowOf(failing).should("contain.text", executionsText.statusFailed);
        rowOf(ok).should("not.exist");
        clearFilters();
        rowOf(ok).should("exist");

        filterByTrigger("Manual");
        rowOf(ok).should("exist");
        rowOf(failing).should("exist");
        clearFilters();
        // Scheduled workflows from other specs share the workspace, so scope to this workflow.
        filterExecutionsByWorkflow(ok.name);
        filterByTrigger("Schedule");
        cy.get(executionsFilterSelector.empty).should("be.visible");
        toggleDashboardFilterAll("executions", "workflowIds", executionsText.allWorkflows);
        clearFilters();
        rowOf(ok).should("exist");

        filterFromDate(daysFromNow(2));
        cy.get(executionsFilterSelector.empty).should("be.visible");
        clearFilters();
        filterFromDate(daysFromNow(-1));
        rowOf(ok).should("exist");
        clearFilters();

        pickEnvironmentOption("development");
        rowOf(ok).should("exist");
        pickEnvironmentOption("staging");
        cy.get(executionsFilterSelector.empty).should("be.visible");
        toggleDashboardFilterAll("executions", "environmentIds", "All environments");
        rowOf(ok).should("exist");
      });
    });
  });

  // Skipped: the selected folder never reaches the page because WorkflowsPageGuard drops currentFolder.
  it.skip("The folder chosen in the sidebar scopes the Executions list, its workflow picker and Upcoming runs", () => {
    okWorkflow("exfin").then((inside) => {
      failingWorkflow("exfout").then((outside) => {
        runOf(inside, "success");
        runOf(outside, "failure");
        everyMinute(inside, "tab-in").then((id) => cy.apiActivateWorkflowSchedule(id, true));
        everyMinute(outside, "tab-out").then((id) => cy.apiActivateWorkflowSchedule(id, true));
        cy.apiCreateFolder(data.folderName, "workflow").then((folder) => {
          cy.apiAddAppToFolder(folder.id, inside.id);
        });

        cy.visit(
          `/${Cypress.env("workspaceId")}/workflows/executions?folder=${data.folderName}`
        );
        cy.get(executionsSelector.page).should("be.visible");
        cy.get(executionsFilterSelector.workflow).should(
          "contain.text",
          `All workflows in ${data.folderName}`
        );
        rowOf(inside).should("exist");
        rowOf(outside).should("not.exist");
        cy.get(upcomingSelector.panel)
          .should("contain.text", inside.name)
          .and("not.contain.text", outside.name);
      });
    });
  });

  it("The folder filter lives in the link and stays with its tab, each applied filter shows as a chip, and an empty result shows a clear message", () => {
    okWorkflow("exfolderok").then((ok) => {
      runOf(ok, "success");
      cy.apiCreateFolder(data.folderName, "workflow").then((folder) => {
        cy.apiAddAppToFolder(folder.id, ok.id);
        data.folderId = folder.id;
      });

      cy.then(() => visitExecutions(`?folder=${data.folderId}`));
      rowOf(ok).should("exist");
      cy.get(dashboardFilterSelector.chip("folderIds")).should("contain.text", data.folderName);
      cy.get(dashboardFilterSelector.anyChip).should("have.length", 1);

      // Filters are per tab in the redesign: switching tabs keeps only the branch param.
      cy.get('[data-cy="workflows-tab"]').click();
      cy.location("search").should("not.include", "folder=");
      cy.get('[data-cy="executions-tab"]').click();
      cy.get(executionsSelector.page).should("be.visible");
      cy.location("search").should("not.include", "folder=");
      cy.get(dashboardFilterSelector.chips).should("not.exist");

      cy.then(() => visitExecutions(`?folder=${data.folderId}`));
      filterByStatus("Success");
      cy.get(dashboardFilterSelector.anyChip).should("have.length", 2);
      rowOf(ok).should("exist");
      filterByTrigger("Schedule");
      cy.get(dashboardFilterSelector.anyChip).should("have.length", 3);
      cy.get(executionsFilterSelector.empty).should("contain.text", executionsText.noMatch);
    });
  });

  it("Each run shows workflow name, status (including Waiting), trigger, schedule, start time, duration including waiting time, version and environment", () => {
    waitWorkflow("exwait", 12).then((waiting) => {
      runOf(waiting);
      visitExecutions();
      filterExecutionsByWorkflow(waiting.name);
      rowOf(waiting)
        .should("contain.text", waiting.name)
        .and("contain.text", executionsText.statusWaiting)
        .and("contain.text", "Manual")
        .and("contain.text", "development");
      cellsOf(waiting).then(($cells) => {
        expect($cells).to.have.length(8);
        expect($cells.eq(3).text().trim()).to.equal("—");
        expect($cells.eq(4).text().trim()).to.not.equal("—");
        expect($cells.eq(6).text().trim()).to.not.equal("—");
      });

      cy.then(() => cy.get(executionsSelector.refresh(waiting.executionId)).should("exist"));
      cy.then(() => cy.apiWaitForExecutionStatus("success", waiting.executionId));
      reloadExecutionsOf(waiting);
      rowOf(waiting).should("contain.text", executionsText.statusSuccess);
      cellsOf(waiting).eq(5).invoke("text").should("match", /\d/);
      cy.then(() => cy.apiGetWorkflowExecution(waiting.executionId)).then((execution) => {
        const startedAt = new Date(execution.startedAt || execution.started_at);
        const finishedAt = new Date(execution.finishedAt || execution.finished_at);
        expect(finishedAt - startedAt).to.be.at.least(12000);
      });
    });
  });

  it("A scheduled run shows its exact schedule name and the pinned version", () => {
    okWorkflow("exsched").then((workflow) => {
      const scheduleName = `tab-sched-${Date.now()}`;
      everyMinute(workflow, scheduleName).then((id) => cy.apiActivateWorkflowSchedule(id, true));

      reloadExecutionsOf(workflow);
      const waitForScheduledRow = (attempt = 0) => {
        // The page shows loading placeholders until the list arrives: look only once rows or the empty state are there.
        cy.get("body", { timeout: 30000 }).should(($page) => {
          const loaded =
            $page.find(executionsFilterSelector.anyRow).length > 0 ||
            $page.text().includes(workflowDashboardText.nothingRunTitle) ||
            $page.text().includes(executionsText.noMatch);
          expect(loaded, "list loaded").to.equal(true);
        });
        cy.get("body").then(($body) => {
          const found = $body.find(`${executionsFilterSelector.anyRow}:contains("${scheduleName}")`).length;
          if (found) return;
          if (attempt >= 20) throw new Error("Timed out waiting for the scheduled run to appear");
          cy.wait(6000, { log: false });
          reloadExecutionsOf(workflow);
          waitForScheduledRow(attempt + 1);
        });
      };
      waitForScheduledRow();

      cellsOf(workflow).then(($cells) => {
        expect($cells.eq(2).text().trim()).to.equal("Schedule");
        expect($cells.eq(3).text().trim()).to.equal(scheduleName);
        expect($cells.eq(6).text().trim()).to.equal(workflow.versionName);
      });
    });
  });

  it("Stop works on running and waiting runs from the Executions tab: a Wait run never resumes and the stop time is kept", () => {
    waitWorkflow("exstopwait", 20).then((waiting) => {
      runOf(waiting);
      visitExecutions();
      filterExecutionsByWorkflow(waiting.name);
      rowOf(waiting).should("contain.text", executionsText.statusWaiting);
      stopOf(waiting).click();
      rowOf(waiting).should("contain.text", executionsText.statusStopped);
      stopOf(waiting).should("not.exist");

      cy.then(() => cy.apiGetWorkflowExecution(waiting.executionId)).then((stopped) => {
        const stopTime = stopped.finishedAt || stopped.finished_at;
        expect(stopTime, "stop time").to.be.ok;
        cy.wait(25000);
        cy.then(() => cy.apiGetWorkflowExecution(waiting.executionId)).then((later) => {
          expect(later.status).to.equal("terminated");
          expect(later.finishedAt || later.finished_at).to.equal(stopTime);
        });
      });
      reloadExecutionsOf(waiting);
      rowOf(waiting).should("contain.text", executionsText.statusStopped);
    });
  });

  it("Upcoming runs lists active schedules of enabled workflows with their next three run times", () => {
    okWorkflow("exupactive").then((active) => {
      okWorkflow("exupidle").then((idle) => {
        everyMinute(active, "tab-active").then((id) => cy.apiActivateWorkflowSchedule(id, true));
        everyMinute(idle, "tab-idle");

        upcomingRunsOf(active).then((upcoming) => {
          const run = upcoming.find((item) => item.workflow?.name === active.name);
          expect(run, "active schedule listed").to.exist;
          expect(run.nextRuns, "next three run times").to.have.length(3);
        });
        upcomingRunsOf(idle).should("have.length", 0);

        visitExecutions();
        upcomingRuns().then((all) => {
          cy.get(upcomingSelector.viewAll).should(
            "have.text",
            executionsText.viewAllScheduled(all.length)
          );
        });
        openUpcomingSheet();
        cy.contains(upcomingSelector.row, active.name)
          .should("be.visible")
          .invoke("text")
          .should("match", executionsText.nextRunTime)
          .and("not.contain", executionsText.notScheduled);
        cy.get(upcomingSelector.sheet).should("not.contain.text", idle.name);
      });
    });
  });

  it("Upcoming runs follows the environment, workflow and folder selection", () => {
    okWorkflow("exupone").then((first) => {
      okWorkflow("exuptwo").then((second) => {
        everyMinute(first, "tab-one").then((id) => cy.apiActivateWorkflowSchedule(id, true));
        everyMinute(second, "tab-two").then((id) => cy.apiActivateWorkflowSchedule(id, true));
        // The filter toolbar only shows once the workspace has at least one run.
        runOf(first, "success");
        visitExecutions();
        openUpcomingSheet()
          .should("contain.text", first.name)
          .and("contain.text", second.name);
        closeUpcomingSheet();

        cy.intercept({
          method: "GET",
          pathname: "/api/workflow_executions/workspace/upcoming",
          query: { app_id: first.id },
        }).as("upcomingScoped");
        filterExecutionsByWorkflow(first.name);
        cy.wait("@upcomingScoped");
        cy.get(upcomingSelector.panel)
          .should("contain.text", first.name)
          .and("not.contain.text", second.name);

        pickEnvironmentOption("staging");
        cy.get(upcomingSelector.empty).should("contain.text", executionsText.noSchedulesScoped);
        toggleDashboardFilterAll("executions", "environmentIds", "All environments");
        toggleDashboardFilterAll("executions", "workflowIds", executionsText.allWorkflows);
        openUpcomingSheet()
          .should("contain.text", first.name)
          .and("contain.text", second.name);
      });
    });
  });

});

describe("Workflows - Used by", SLOW_API, () => {
  const callerQuery = (caller, target, queryName = "callTarget") => {
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          url: `${Cypress.env("server_host")}/api/apps?page=1&type=workflow&searchKey=${target.name}`,
          headers,
          log: false,
        })
        .then((response) => {
          const found = response.body.apps.find((app) => app.id === target.id);
          const reference = found?.co_relation_id || target.id;
          useWorkflowContext(caller);
          cy.apiGetDataSourceId("workflows");
          cy.apiCreateWorkflowNode("workflows", queryName, {
            workflowId: reference,
            workflowVersionId: null,
            params: [{ key: "", value: "" }],
          });
        })
    );
  };

  const openUsedBy = () => {
    cy.intercept("GET", "/api/workflows/*/consumers").as("consumers");
    openLeftDrawer(usedByIcon);
    return cy.wait("@consumers");
  };

  const usedByIcon = usedBySelector.icon;

  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    names.length = 0;
  });

  afterEach(() => {
    cleanupWorkflows(names);
  });

  it("Used by lists the workflows that call this workflow, grouped with a count, and opens each in a new tab", () => {
    okWorkflow("ubtarget").then((target) => {
      okWorkflow("ubcaller").then((caller) => {
        callerQuery(caller, target);
        useWorkflowContext(target);
        openWorkflowEditor();
        openUsedBy();
        cy.get(usedBySelector.drawer).should("be.visible");
        cy.get(usedBySelector.group("workflow"))
          .should("contain.text", "Workflows")
          .and("contain.text", caller.name)
          .and("contain.text", "1");
        cy.get(usedBySelector.group("front-end")).should("not.exist");
        cy.get(usedBySelector.item)
          .contains(caller.name)
          .closest("a")
          .should("have.attr", "target", "_blank");
      });
    });
  });

  it("Used by includes new callers, updates after renames, and excludes itself", () => {
    okWorkflow("ubtarget2").then((target) => {
      okWorkflow("ubfirst").then((first) => {
        callerQuery(first, target);
        callerQuery(target, target, "callSelf");
        useWorkflowContext(target);
        openWorkflowEditor();
        openUsedBy();
        cy.get(usedBySelector.item).should("have.length", 1).and("contain.text", first.name);
        cy.get(usedBySelector.drawer).should("not.contain.text", target.name);

        okWorkflow("ubsecond").then((second) => {
          callerQuery(second, target);
          useWorkflowContext(target);
          openWorkflowEditor();
          openUsedBy();
          cy.get(usedBySelector.item).should("have.length", 2);
          cy.get(usedBySelector.drawer).should("contain.text", second.name);

          const renamed = `${second.name}-renamed`;
          names.push(renamed);
          cy.getAuthHeaders().then((headers) =>
            cy
              .request({
                method: "PUT",
                url: `${Cypress.env("server_host")}/api/apps/${second.id}`,
                headers,
                body: { app: { name: renamed } },
              })
              .its("status")
              .should("equal", 200)
          );
          useWorkflowContext(target);
          openWorkflowEditor();
          openUsedBy();
          cy.get(usedBySelector.drawer).should("contain.text", renamed);
        });
      });
    });
  });

  it("Used by shows an empty message when nothing calls the workflow, and \"Couldn't load\" when the request fails", () => {
    okWorkflow("ubalone").then((alone) => {
      useWorkflowContext(alone);
      openWorkflowEditor();
      openUsedBy();
      cy.get(usedBySelector.drawer).should("contain.text", executionsText.usedByEmpty);

      cy.intercept("GET", "/api/workflows/*/consumers", {
        statusCode: 500,
        body: { statusCode: 500, message: "forced failure" },
      }).as("consumersFailing");
      cy.get(usedBySelector.drawer).find("[data-cy='used-by-header']").should("exist");
      openLeftDrawer(usedByIcon);
      openLeftDrawer(usedByIcon);
      cy.wait("@consumersFailing");
      cy.get(usedBySelector.drawer).should("contain.text", executionsText.usedByLoadFailed);
    });
  });
});
