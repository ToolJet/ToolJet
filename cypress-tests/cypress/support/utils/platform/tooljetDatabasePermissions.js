import { commonSelectors } from "Selectors/common";
import { apiAddUserToGroup, apiCreateGroup } from "Support/utils/manageGroups";
import {
  apiCreateTable,
  apiSeedSql,
  getEnvironmentIds,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

export const tjdbPermissionMessages = {
  // source: server/src/modules/tooljet-db/services/postgrest-proxy.service.ts
  rowChangeRefused: "You don't have permission to change rows of this table",
  // source: server/src/modules/tooljet-db/services/tooljet-db-data-operations.service.ts
  restricted: (table) =>
    `You don't have permission to run queries on the "${table}" table. Ask a workspace admin for access.`,
  // source: server/src/modules/group-permissions/util-services/granular-permissions.util.service.ts
  foreignTable: "One or more ToolJet Database tables do not exist in this workspace",
  // source: server/src/modules/app/guards/ability.guard.ts
  noAccess: "You do not have permission to access this resource",
  // source: server/src/modules/group-permissions/util-services/granular-permissions.util.service.ts
  noTables: "Choose at least one ToolJet Database table, or choose All tables",
};

const serverRequest = (method, path, body) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method,
      url: `${Cypress.env("server_host")}/api${path}`,
      headers,
      body,
      failOnStatusCode: false,
      log: false,
    })
  );

/**
 * @tjOp    api · any server route as the logged-in user, never fails on a non-2xx status
 * @tjUsage tjdbPermissionRequest("GET", "/authorize")
 */
export const tjdbPermissionRequest = serverRequest;

/**
 * @tjOp    names · retry-safe unique table and entity names (tables: letters, digits, underscores, max 32)
 * @tjUsage tjdbTableName("t1") · tjdbEntityName("grp")
 */
export const tjdbTableName = (tag) =>
  `tjdbp_${tag}_${Date.now().toString(36)}${Cypress.currentRetry}`.slice(0, 32);
let nameCounter = 0;
export const tjdbEntityName = (entity) =>
  `tjdb-perm-${entity}-${Date.now().toString(36)}${(nameCounter++).toString(36)}-a${Cypress.currentRetry}`;

/**
 * @tjOp    workspace · create a workspace for one test and log the admin into it (no page visit)
 * @tjUsage createTjdbPermissionWorkspace().then(({ id, slug }) => …) · archiveTjdbPermissionWorkspace()
 */
export const createTjdbPermissionWorkspace = () => {
  const slug = tjdbEntityName("ws");
  cy.apiLogin();
  return cy.apiCreateWorkspace(slug, slug).then((response) => {
    const workspace = { id: response.body.organization_id, slug };
    Cypress.env("tjdbPermissionWorkspace", workspace);
    cy.apiLogin(undefined, undefined, workspace.id);
    return cy.wrap(workspace);
  });
};

export const archiveTjdbPermissionWorkspace = () =>
  cy.then(() => {
    const workspace = Cypress.env("tjdbPermissionWorkspace");
    if (!workspace) return;
    cy.apiLogin();
    cy.apiArchiveWorkspace(workspace.id);
    cy.then(() => Cypress.env("tjdbPermissionWorkspace", null));
  });

/**
 * @tjOp    session · log a user (default: the admin) into the current permission workspace
 * @tjUsage loginToTjdbWorkspace(email) · loginToTjdbWorkspace()
 */
export const loginToTjdbWorkspace = (email) =>
  cy.then(() => cy.apiLogin(email, undefined, Cypress.env("tjdbPermissionWorkspace").id));

/**
 * @tjOp    ui · open the Database page of the permission workspace and wait for its table list; or prove the page is closed to the user
 * @tjUsage openTjdbDatabasePage() · expectNoTjdbDatabasePage()
 */
export const openTjdbDatabasePage = () => {
  cy.intercept("GET", "**/api/tooljet-db/organizations/*/tables*").as("tjdbTables");
  cy.then(() => cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}/database`));
  return cy.wait("@tjdbTables");
};

export const expectNoTjdbDatabasePage = () => {
  cy.then(() => cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}/database`));
  cy.location("pathname").should("not.include", "/database");
  cy.get(commonSelectors.databaseIcon).should("not.exist");
};

/**
 * @tjOp    users · onboard a user with a role into the current workspace, then log the admin back in
 * @tjUsage onboardTjdbUser("builder").then((email) => …)
 */
export const onboardTjdbUser = (role) => {
  const email = `${tjdbEntityName(role)}@example.com`;
  cy.apiFullUserOnboarding(`tjdb perm ${role}`, email, role);
  loginToTjdbWorkspace();
  return cy.wrap(email);
};

/**
 * @tjOp    groups · create a custom group with members; yields { id, name }
 * @tjUsage createTjdbGroup([builderEmail]).then((group) => …)
 */
export const createTjdbGroup = (members = []) => {
  const name = tjdbEntityName("grp");
  return apiCreateGroup(name).then((groupId) => {
    members.forEach((email) => apiAddUserToGroup(groupId, email));
    return cy.wrap({ id: groupId, name });
  });
};

/**
 * @tjOp    groups · read a group's granular rows and keep the ToolJet Database ones
 * @tjUsage listGranularRows(groupId).then((rows) => tjdbRowsOf(rows))
 */
export const listGranularRows = (groupId) =>
  serverRequest("GET", `/v2/group-permissions/${groupId}/granular-permissions`).then((response) => {
    expect(response.status, "list granular permissions").to.eq(200);
    return response.body;
  });

export const tjdbRowsOf = (granular) =>
  (Array.isArray(granular) ? granular : granular.granularPermissions || []).filter(
    (row) => row.type === "tooljet_db_table"
  );

/**
 * @tjOp    groups · add, update or delete a ToolJet Database granular row (yields the raw response)
 * @tjUsage addTjdbGranularRow(groupId, { canEdit: true, tableIds: [id] }) · updateTjdbGranularRow(rowId, body) · deleteTjdbGranularRow(rowId)
 */
export const addTjdbGranularRow = (
  groupId,
  { isAll = false, canEdit = false, canUse = false, canRunQuery = true, tableIds = [], name } = {}
) =>
  serverRequest("POST", `/v2/group-permissions/${groupId}/granular-permissions/tooljet-db`, {
    name: name || tjdbEntityName("row"),
    groupId,
    isAll,
    type: "tooljet_db_table",
    createResourcePermissionObject: {
      action: { canEdit, canUse, canRunQuery },
      resourcesToAdd: tableIds.map((tableId) => ({ tableId })),
    },
  });

export const updateTjdbGranularRow = (rowId, body) =>
  serverRequest("PUT", `/v2/group-permissions/granular-permissions/tooljet-db/${rowId}`, body);

export const deleteTjdbGranularRow = (rowId) =>
  serverRequest("DELETE", `/v2/group-permissions/granular-permissions/tooljet-db/${rowId}`);

/**
 * @tjOp    groups · remove the default Builder group's ToolJet Database row (a Custom row needs a table); restore it to All tables + Edit
 * @tjUsage narrowBuilderTjdbRow() in the test · restoreBuilderTjdbRow() in afterEach (restore proven with a GET)
 */
export const narrowBuilderTjdbRow = () =>
  cy.apiGetGroupId("builder").then((builderId) =>
    listGranularRows(builderId).then((granular) => {
      const row = tjdbRowsOf(granular)[0];
      expect(row, "default Builder group has a ToolJet Database row").to.exist;
      return deleteTjdbGranularRow(row.id).its("status").should("be.oneOf", [200, 204]);
    })
  );

export const restoreBuilderTjdbRow = () =>
  cy.then(() => {
    if (!Cypress.env("tjdbPermissionWorkspace")) return;
    loginToTjdbWorkspace();
    cy.apiGetGroupId("builder").then((builderId) =>
      listGranularRows(builderId).then((granular) => {
        const row = tjdbRowsOf(granular)[0];
        if (!row) {
          return addTjdbGranularRow(builderId, { isAll: true, canEdit: true, name: "ToolJet Database" })
            .its("status")
            .should("eq", 201);
        }
        return updateTjdbGranularRow(row.id, {
          isAll: true,
          actions: { canEdit: true, canUse: false, canRunQuery: true },
        })
          .its("status")
          .should("be.oneOf", [200, 201]);
      })
    );
    cy.apiGetGroupId("builder").then((builderId) =>
      listGranularRows(builderId).then((granular) => {
        const row = tjdbRowsOf(granular)[0];
        expect(row.isAll, "Builder ToolJet Database row back to All tables").to.eq(true);
        expect(row.tooljetDbTablesGroupPermission.canEdit, "Builder ToolJet Database row back to Edit").to.eq(true);
      })
    );
  });

/**
 * @tjOp    tooljet-db · call the row proxy for a table in an environment (never fails on non-2xx)
 * @tjUsage tjdbProxy("POST", tableId, envId, { body: { name: "x" } }) · tjdbProxy("PATCH", tableId, envId, { query: "name=eq.a", body })
 */
export const tjdbProxy = (method, tableId, environmentId, { query = "", body } = {}) =>
  serverRequest(
    method,
    `/tooljet-db/proxy/${tableId}${query ? `?${query}&` : "?"}environment_id=${environmentId}`,
    body
  );

// a query run answers 201 either way; a refusal is status "failed" with data.type "tj-403"
const refusalText = (body) => {
  const responseBody = body?.data?.responseObject?.responseBody;
  return [
    body?.message,
    typeof responseBody === "string" ? responseBody : JSON.stringify(responseBody ?? ""),
  ].join(" ");
};

/**
 * @tjOp    tooljet-db · first proxy write after a schema change: retry only while PostgREST answers its schema-cache 409
 * @tjUsage tjdbProxyWriteWhenSchemaReady("POST", tableId, envId, { body: { name: "x" } }).its("status").should("eq", 201)
 */
export const tjdbProxyWriteWhenSchemaReady = (method, tableId, environmentId, options = {}, attemptsLeft = 150) =>
  tjdbProxy(method, tableId, environmentId, options).then((response) => {
    const schemaCacheMiss = response.status === 409 && /schema cache/i.test(JSON.stringify(response.body));
    if (!schemaCacheMiss) return response;
    expect(
      attemptsLeft,
      `PostgREST schema cache never picked up table ${tableId}: ${JSON.stringify(response.body).slice(0, 200)}`
    ).to.be.greaterThan(0);
    return tjdbProxyWriteWhenSchemaReady(method, tableId, environmentId, options, attemptsLeft - 1);
  });

/**
 * @tjOp    assert · true when a run response body is a Restrict refusal for the table
 * @tjUsage calls.some((call) => isRunRestricted(call.response.body, tableName))
 */
export const isRunRestricted = (body, table) =>
  body?.status === "failed" &&
  body?.data?.type === "tj-403" &&
  refusalText(body).includes(tjdbPermissionMessages.restricted(table));

/**
 * @tjOp    assert · a query run was refused by Restrict / ran / was not refused by Restrict
 * @tjUsage expectRunRestricted(response, tableName) · expectRunOk(response) · expectRunNotRestricted(response, tableName)
 */
export const expectRunRestricted = (response, table) => {
  expect(response.body.status, "run refused").to.eq("failed");
  expect(response.body.data?.type, "refusal type").to.eq("tj-403");
  expect(refusalText(response.body)).to.include(tjdbPermissionMessages.restricted(table));
};

export const expectRunOk = (response) => {
  expect(response.status).to.eq(201);
  expect(response.body.status, JSON.stringify(response.body).slice(0, 200)).to.eq("ok");
};

export const expectRunNotRestricted = (response, table) => {
  expect(refusalText(response.body), "not refused by Restrict").not.to.include(
    tjdbPermissionMessages.restricted(table)
  );
  expect(response.body.data?.type, "no tj-403").not.to.eq("tj-403");
};

/**
 * @tjOp    setup · per-test workspace with two seeded tables; yields { envs, t1, t2 }
 * @tjUsage setupTjdbPermissionTables(["one", "two"]).then((ctx) => …)
 */
export const setupTjdbPermissionTables = (seedValues = ["seed", "seed"]) => {
  const ctx = { t1: { name: tjdbTableName("t1") }, t2: { name: tjdbTableName("t2") } };
  createTjdbPermissionWorkspace();
  getEnvironmentIds().then((ids) => (ctx.envs = ids));
  [ctx.t1, ctx.t2].forEach((table, index) => {
    apiCreateTable(table.name).then((id) => (table.id = id));
    cy.then(() =>
      apiSeedSql(table.id, `INSERT INTO {{self}} (name) VALUES ('${seedValues[index]}')`, ctx.envs.development)
        .its("status")
        .should("eq", 201)
    );
  });
  return cy.wrap(ctx);
};

/**
 * @tjOp    assert · response body as text with JSON-escaped quotes undone, for message checks
 * @tjUsage tjdbBodyText(response.body).should include the Restrict message
 */
export const tjdbBodyText = (body) => JSON.stringify(body ?? "").replace(/\\"/g, '"');

/**
 * @tjOp    wait · re-read until a condition holds, pacing each read (for background runs: schedules, async webhooks)
 * @tjUsage pollTjdb(() => tjdbPermissionRequest("GET", path), (r) => r.body.done, "run finished")
 */
export const pollTjdb = (read, isDone, description, attemptsLeft = 60, intervalMs = 2000) =>
  read().then((value) => {
    if (isDone(value)) return cy.wrap(value, { log: false });
    expect(attemptsLeft, `waiting for ${description}`).to.be.greaterThan(0);
    return cy
      .wrap(null, { log: false })
      .then(() => Cypress.Promise.delay(intervalMs))
      .then(() => pollTjdb(read, isDone, description, attemptsLeft - 1, intervalMs));
  });

/**
 * @tjOp    workflows · as the logged-in user, build start -> tjdb1 (list rows of a table) -> response; yields { id, versionId, versionName, environmentId }
 * @tjUsage buildTjdbListWorkflow(tableId).then((workflow) => …)
 */
export const buildTjdbListWorkflow = (tableId) => {
  const workflow = { name: tjdbEntityName("wf") };
  cy.apiCreateWorkflow(workflow.name);
  cy.apiFetchWorkflowContext();
  cy.apiGetDataSourceId("tooljetdb");
  cy.then(() => cy.apiCreateWorkflowNode("tooljetdb", "tjdb1", { table_id: tableId, operation: "list_rows", list_rows: {} }));
  cy.apiWireWorkflowDefinition({
    processingNodeName: "tjdb1",
    processingKind: "tooljetdb",
    defaultParams: "{}",
    responseCode: "return tjdb1.data",
    responseStatus: "200",
  });
  return cy.then(() =>
    Object.assign(workflow, {
      id: Cypress.env("workflowId"),
      versionId: Cypress.env("editingVersionId"),
      versionName: Cypress.env("editingVersionName"),
      environmentId: Cypress.env("environmentId"),
    })
  );
};

/**
 * @tjOp    workflows · wait for the newest finished run of a workflow version and yield its detail
 * @tjUsage waitForTjdbWorkflowRun(versionId, (row) => row.scheduleId === id).then((execution) => …)
 */
export const waitForTjdbWorkflowRun = (versionId, matches = () => true, attempts = 60) =>
  pollTjdb(
    () =>
      serverRequest("GET", `/workflow_executions?appVersionId=${versionId}&page=1&per_page=10`).then((list) =>
        (list.body?.data || []).find((row) => matches(row) && row.executed)
      ),
    Boolean,
    `a finished run of version ${versionId}`,
    attempts
  ).then((row) => serverRequest("GET", `/workflow_executions/${row.id}`).its("body"));
