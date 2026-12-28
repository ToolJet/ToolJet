import { workflowSelector } from "Selectors/platform/workflows";
import { apiAddUserToGroup } from "Support/utils/manageGroups";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  buildTjdbListWorkflow,
  createTjdbGroup,
  loginToTjdbWorkspace,
  onboardTjdbUser,
  pollTjdb,
  setupTjdbPermissionTables,
  tjdbBodyText,
  tjdbEntityName,
  tjdbPermissionMessages,
  tjdbPermissionRequest,
  waitForTjdbWorkflowRun,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiCreateResource,
  apiDropTables,
  apiPromote,
  apiPromoteAppVersion,
  apiPublishVersion,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

// Product rule: every workflow start checks "Restrict query run" against the workflow owner, never the caller.
describe("ToolJet Database — Restrict query run on workflow starts", () => {
  let ctx;
  let owner;
  let other;
  let group;
  let workflow;
  const resources = [];
  const schedules = [];

  const restrict = (email) => {
    loginToTjdbWorkspace();
    cy.then(() => apiAddUserToGroup(group.id, email));
  };

  const restrictedMessage = () => tjdbPermissionMessages.restricted(ctx.t1.name);

  const buildAsOwner = () => {
    loginToTjdbWorkspace(owner);
    cy.then(() => buildTjdbListWorkflow(ctx.t1.id)).then((built) => {
      workflow = built;
      resources.push(built.id);
    });
  };

  const useWorkflow = () =>
    cy.then(() => {
      Cypress.env("workflowId", workflow.id);
      Cypress.env("editingVersionId", workflow.versionId);
      Cypress.env("environmentId", workflow.environmentId);
    });

  // the execution API runs the editing version and answers once the run has finished
  const runThroughApiAs = (email) => {
    loginToTjdbWorkspace(email);
    useWorkflow();
    return cy.apiRunWorkflow().then((response) => {
      expect(response.status, tjdbBodyText(response.body).slice(0, 300)).to.eq(201);
      return pollTjdb(
        () => cy.apiGetWorkflowExecution(response.body.workflowExecution.id),
        (execution) => execution.executed || ["success", "failure"].includes(execution.status),
        "the execution API run to finish"
      );
    });
  };

  const expectRefused = (execution) => {
    const text = tjdbBodyText(execution);
    expect(execution.status, text.slice(0, 300)).not.to.eq("success");
    expect(text, "the run fails with the Restrict message").to.include(restrictedMessage());
  };

  const expectRan = (execution) => {
    const text = tjdbBodyText(execution);
    expect(text, "the run is not refused by Restrict").not.to.include(restrictedMessage());
    expect(execution.status, text.slice(0, 300)).to.eq("success");
  };

  // the editor runs synchronously; its trigger answers with { result: { executionId, executionStatus } }
  const runFromEditorAs = (email) => {
    loginToTjdbWorkspace(email);
    // the Run button sends the environment the editor loads after the workflow itself
    cy.intercept("GET", "**/api/app-environments/init*").as("environments");
    cy.then(() => cy.openWorkflow("", Cypress.env("workspaceId"), workflow.id));
    cy.wait("@environments");
    cy.intercept("POST", "**/api/workflow_executions/*/trigger").as("editorRun");
    cy.get(workflowSelector.workflowRunButton).should("be.enabled").click();
    return cy.wait("@editorRun", { responseTimeout: 60000 }).then((call) => {
      expect(call.request.body.environmentId, "the editor sends its environment").to.be.a("string").and.not.be.empty;
      expect(call.response.statusCode, tjdbBodyText(call.response.body).slice(0, 300)).to.be.oneOf([200, 201]);
      return call.response.body.result;
    });
  };

  const webhook = ({ async = false } = {}) =>
    cy.then(() => {
      loginToTjdbWorkspace(owner);
      useWorkflow();
      cy.apiSetWorkflowWebhookEnabled(true);
      return cy.apiGetWorkflowToken().then((token) =>
        cy
          .apiTriggerWorkflowWebhook({
            idOrName: workflow.id,
            token,
            async,
            qs: { version: workflow.versionName, environment: "development" },
          })
          .then((response) => ({ response, token }))
      );
    });

  beforeEach(() => {
    setupTjdbPermissionTables(["one", "two"]).then((setup) => (ctx = setup));
    cy.skipWalkthrough();
    onboardTjdbUser("builder").then((email) => (owner = email));
    onboardTjdbUser("builder").then((email) => (other = email));
    cy.then(() => createTjdbGroup()).then((created) => (group = created));
    cy.then(() =>
      addTjdbGranularRow(group.id, { canRunQuery: false, tableIds: [ctx.t1.id] }).its("status").should("eq", 201)
    );
  });

  afterEach(() => {
    loginToTjdbWorkspace();
    cy.then(() => schedules.splice(0).forEach((id) => tjdbPermissionRequest("DELETE", `/workflow-schedules/${id}`)));
    cy.then(() => resources.splice(0).forEach((id) => tjdbPermissionRequest("DELETE", `/apps/${id}`)));
    cy.then(() => ctx && apiDropTables([ctx.t1.name, ctx.t2.name]));
    archiveTjdbPermissionWorkspace();
  });

  it("should refuse an Admin's editor Run when the owner is restricted, and the execution API too", () => {
    buildAsOwner();
    restrict(owner);
    runFromEditorAs(undefined).then((result) => {
      expect(result.executionStatus, "editor run status").not.to.eq("completed");
      cy.apiGetWorkflowExecution(result.executionId).then(expectRefused);
    });
    runThroughApiAs().then(expectRefused);
  });

  it("should run the workflow of an unrestricted owner when the caller is restricted", () => {
    buildAsOwner();
    restrict(other);
    runFromEditorAs(other).then((result) => {
      cy.apiGetWorkflowExecution(result.executionId).then(expectRan);
      expect(result.executionStatus, "editor run status").to.eq("completed");
    });
    runThroughApiAs(other).then(expectRan);
    runThroughApiAs(owner).then(expectRan);
  });

  it("should check only the owner when a released app starts the workflow", () => {
    let endUser;
    let app;
    let queryId;
    const appName = tjdbEntityName("app");
    buildAsOwner();
    [ctx.envs.development, ctx.envs.staging].forEach((environmentId) =>
      cy.then(() => apiPromote(ctx.t1.id, environmentId).its("status").should("eq", 201))
    );
    cy.then(() => {
      const resource = { id: workflow.id, versionId: workflow.versionId };
      apiPublishVersion(resource, "v1");
      apiPromoteAppVersion(resource, ctx.envs.development).its("status").should("be.oneOf", [200, 201]);
      apiPromoteAppVersion(resource, ctx.envs.staging).its("status").should("be.oneOf", [200, 201]);
      cy.apiReleaseApp(workflow.name);
    });
    loginToTjdbWorkspace();
    onboardTjdbUser("end-user").then((email) => (endUser = email));
    cy.apiCreateGranularPermission("end-user", tjdbEntityName("view"), "app", { canView: true }, [], true);
    apiCreateResource("front-end", appName).then((resource) => {
      app = { ...resource, name: appName };
      resources.push(resource.id);
    });
    cy.then(() =>
      tjdbPermissionRequest(
        "GET",
        `/data-sources/${Cypress.env("workspaceId")}/environments/${app.environmentId}/versions/${app.versionId}`
      ).then((response) => {
        const workflowSource = response.body.data_sources.find((source) => source.kind === "workflows");
        expect(workflowSource, "the app offers the workflows source").to.exist;
        return tjdbPermissionRequest("POST", `/data-queries/data-sources/${workflowSource.id}/versions/${app.versionId}`, {
          app_id: app.id,
          app_version_id: app.versionId,
          name: "wf_query",
          kind: "workflows",
          options: { workflowId: workflow.id, params: [], runOnPageLoad: true },
          data_source_id: workflowSource.id,
          plugin_id: null,
        }).then((created) => {
          expect(created.status, "add the workflow query").to.eq(201);
          queryId = created.body.id;
        });
      })
    );
    cy.then(() => {
      apiPublishVersion(app, "v1");
      apiPromoteAppVersion(app, ctx.envs.development).its("status").should("be.oneOf", [200, 201]);
      apiPromoteAppVersion(app, ctx.envs.staging).its("status").should("be.oneOf", [200, 201]);
      cy.apiReleaseApp(appName);
    });
    const openReleasedAppAs = (email) => {
      cy.then(() => loginToTjdbWorkspace(email));
      cy.intercept("POST", "**/api/workflow_executions/*/trigger").as("appRun");
      cy.then(() =>
        tjdbPermissionRequest("GET", `/apps/${app.id}`).then((response) => cy.visit(`/applications/${response.body.slug}`))
      );
      return cy.wait("@appRun", { responseTimeout: 60000 }).then((call) => {
        expect(call.request.body.queryId, "the app's saved workflow query").to.eq(queryId);
        expect(call.response.statusCode, tjdbBodyText(call.response.body).slice(0, 300)).to.be.oneOf([200, 201]);
        return call.response.body.result;
      });
    };
    // the app gets only { executionId, executionStatus }; the admin reads the run itself
    const runDetail = (result) => {
      loginToTjdbWorkspace();
      return cy.then(() => cy.apiGetWorkflowExecution(result.executionId));
    };
    cy.then(() => restrict(endUser));
    cy.then(() => openReleasedAppAs(endUser)).then((result) => {
      expect(result.executionStatus, "the caller's Restrict alone does not block").to.eq("completed");
      runDetail(result).then(expectRan);
    });
    restrict(owner);
    cy.then(() => openReleasedAppAs(endUser)).then((result) => {
      expect(result.executionStatus, "the owner's Restrict blocks every caller").to.eq("failed");
      runDetail(result).then(expectRefused);
    });
  });

  it("should refuse a webhook start, sync and async, when the owner is restricted", () => {
    buildAsOwner();
    restrict(owner);
    webhook().then(({ response }) => {
      expect(response.status, tjdbBodyText(response.body).slice(0, 300)).to.eq(422);
      expect(response.body.error?.data?.type, "refusal type").to.eq("tj-403");
      expect(tjdbBodyText(response.body)).to.include(restrictedMessage());
    });
    webhook({ async: true }).then(({ response }) => {
      expect(response.status, tjdbBodyText(response.body).slice(0, 300)).to.be.oneOf([200, 201, 202]);
      const executionId = response.body.workflow_execution_id;
      expect(executionId, `async start answers with a run id: ${tjdbBodyText(response.body).slice(0, 200)}`).to.exist;
      pollTjdb(
        () => cy.apiGetWorkflowExecution(executionId),
        // a queued run already reads status "success"; only `executed` marks the end
        (execution) => execution.executed,
        "the async webhook run to finish"
      ).then(expectRefused);
    });
  });

  it("should run a webhook start when only an unrelated user is restricted", () => {
    buildAsOwner();
    restrict(other);
    webhook().then(({ response }) => {
      expect(response.status, tjdbBodyText(response.body).slice(0, 300)).to.be.oneOf([200, 201]);
      expect(tjdbBodyText(response.body)).to.include("one").and.not.include(restrictedMessage());
    });
  });

  it("should follow the owner's Restrict on schedule ticks, not the schedule's creator", () => {
    buildAsOwner();
    const tick = (workflowOwner, creatorEmail) => {
      loginToTjdbWorkspace(workflowOwner);
      useWorkflow();
      cy.then(() => cy.apiSetWorkflowEnabled(true, workflow.id));
      loginToTjdbWorkspace(creatorEmail);
      return cy
        .apiCreateWorkflowSchedule({
          type: "cron",
          details: { minute: "*", hours: "*", dayOfMonth: "*", month: "*", dayOfWeek: "*" },
          appVersionId: workflow.versionId,
          environmentId: workflow.environmentId,
        })
        .then((created) => {
          expect(created.status, tjdbBodyText(created.body).slice(0, 200)).to.eq(201);
          schedules.push(created.body.id);
          cy.apiActivateWorkflowSchedule(created.body.id, true);
          return waitForTjdbWorkflowRun(workflow.versionId, (row) => row.scheduleId === created.body.id, 50).then(
            (execution) => {
              cy.apiActivateWorkflowSchedule(created.body.id, false);
              return execution;
            }
          );
        });
    };
    // an unrestricted Admin creates the schedule; the owner's Restrict still refuses the tick
    restrict(owner);
    tick(owner, undefined).then(expectRefused);
    // the restricted owner creates a schedule on a workflow owned by an unrestricted builder; the tick runs
    loginToTjdbWorkspace();
    cy.then(() =>
      cy.apiCreateGranularPermission(group.name, tjdbEntityName("wf-edit"), "workflow", { canEdit: true, canView: true }, [], true)
    );
    loginToTjdbWorkspace(other);
    cy.then(() => buildTjdbListWorkflow(ctx.t1.id)).then((built) => {
      workflow = built;
      resources.push(built.id);
    });
    tick(other, owner).then(expectRan);
  });
});
