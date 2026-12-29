import { commonSelectors } from "Selectors/common";
import { groupsSelector } from "Selectors/platform/manageGroups";
import { workflowSelector } from "Selectors/platform/workflows";
import { tjdbGroupSelectors, tjdbQuerySelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { navigateToManageGroups } from "Support/utils/common";
import { apiAddUserToGroup, apiCreateGroup } from "Support/utils/manageGroups";
import {
  apiAddTableQuery,
  apiCreateResource,
  apiCreateTable,
  apiDropTables,
  apiPromote,
  apiPromoteAppVersion,
  apiPublishVersion,
  apiSeedSql,
  getEnvironmentIds,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

export const tjdbPermissionMessages = {
  restricted: (table) =>
    `You don't have permission to run queries on the "${table}" table. Ask a workspace admin for access.`,
  noAccess: "You do not have permission to access this resource",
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

const currentWorkspace = () => Cypress.env("tjdbPermissionWorkspace");

/**
 * @tjOp    tables · remember a table for cleanupWorkspace()
 * @tjUsage trackTable(name)
 */
export const trackTable = (name) =>
  cy.then(() => Cypress.env("tjdbPermissionTables", [...(Cypress.env("tjdbPermissionTables") || []), name]));

/**
 * @tjOp    workspace · fresh workspace with two seeded tables; logs the admin into it; yields { envs, t1, t2 }
 * @tjUsage setupWorkspace().then((ws) => …) in the test · cleanupWorkspace() in afterEach
 */
export const setupWorkspace = (seedValues = ["one", "two"]) => {
  const ws = { t1: { name: tjdbTableName("t1") }, t2: { name: tjdbTableName("t2") } };
  const slug = tjdbEntityName("ws");
  cy.then(() => Cypress.env("tjdbPermissionTables", []));
  cy.apiLogin();
  cy.apiCreateWorkspace(slug, slug).then((response) => {
    ws.id = response.body.organization_id;
    ws.slug = slug;
    Cypress.env("tjdbPermissionWorkspace", { id: ws.id, slug });
    cy.apiLogin(undefined, undefined, ws.id);
  });
  getEnvironmentIds().then((ids) => (ws.envs = ids));
  [ws.t1, ws.t2].forEach((table, index) => {
    cy.then(() => apiCreateTable(table.name)).then((id) => (table.id = id));
    trackTable(table.name);
    cy.then(() =>
      apiSeedSql(table.id, `INSERT INTO {{self}} (name) VALUES ('${seedValues[index]}')`, ws.envs.development)
        .its("status")
        .should("eq", 201)
    );
  });
  cy.skipWalkthrough();
  return cy.wrap(ws);
};

export const cleanupWorkspace = () =>
  cy.then(() => {
    const workspace = currentWorkspace();
    if (!workspace) return;
    cy.apiLogin(undefined, undefined, workspace.id);
    cy.then(() => apiDropTables(Cypress.env("tjdbPermissionTables") || []));
    cy.apiLogin();
    cy.apiArchiveWorkspace(workspace.id);
    cy.then(() => {
      Cypress.env("tjdbPermissionWorkspace", null);
      Cypress.env("tjdbPermissionTables", []);
    });
  });

/**
 * @tjOp    session · log a user (default: the admin) into the test workspace
 * @tjUsage loginAs(builder) · loginAs()
 */
export const loginAs = (email) => cy.then(() => cy.apiLogin(email, undefined, currentWorkspace().id));

/**
 * @tjOp    users · onboard a user with a role into the test workspace, then log the admin back in; yields the email
 * @tjUsage inviteUser("builder").then((email) => …)
 */
export const inviteUser = (role) => {
  const email = `${tjdbEntityName(role)}@example.com`;
  cy.apiFullUserOnboarding(`tjdb perm ${role}`, email, role);
  loginAs();
  return cy.wrap(email);
};

/**
 * @tjOp    groups · read a group's ToolJet Database granular rows / its Create and Delete flags
 * @tjUsage tjdbRowsOfGroup(groupId).then((rows) => …) · groupFlags(groupId).then((group) => group.tjdbCreate)
 */
export const tjdbRowsOfGroup = (groupId) =>
  serverRequest("GET", `/v2/group-permissions/${groupId}/granular-permissions`).then((response) => {
    expect(response.status, "list granular permissions").to.eq(200);
    const granular = Array.isArray(response.body) ? response.body : response.body.granularPermissions || [];
    return granular.filter((row) => row.type === "tooljet_db_table");
  });

export const groupFlags = (groupId) =>
  serverRequest("GET", "/v2/group-permissions").then(
    (response) => response.body.groupPermissions.find((group) => group.id === groupId)
  );

export const groupByName = (name) =>
  serverRequest("GET", "/v2/group-permissions").then((response) =>
    response.body.groupPermissions.find((group) => group.name === name)
  );

/**
 * @tjOp    groups · create a custom group with members; yields { id, name }
 * @tjUsage createGroup([builder]).then((group) => …)
 */
export const createGroup = (members = []) => {
  const name = tjdbEntityName("grp");
  return apiCreateGroup(name).then((groupId) => {
    members.forEach((email) => apiAddUserToGroup(groupId, email));
    return cy.wrap({ id: groupId, name });
  });
};

const tjdbRowBody = (groupId, { tables = "all", level = "buildWith", restrict = false, name }) => ({
  name: name || tjdbEntityName("row"),
  groupId,
  isAll: tables === "all",
  type: "tooljet_db_table",
  createResourcePermissionObject: {
    action: { canEdit: level === "edit", canUse: level === "buildWith", canRunQuery: !restrict },
    resourcesToAdd: tables === "all" ? [] : tables.map((tableId) => ({ tableId })),
  },
});

/**
 * @tjOp    groups · add a ToolJet Database row (level "edit" | "buildWith" | "none", restrict) and expect 201; addTjdbRow yields the raw response
 * @tjUsage grantTjdb(group.id, { tables: [ws.t1.id], level: "edit", restrict: true }) · addTjdbRow(group.id, opts).its("status")
 */
export const addTjdbRow = (groupId, options = {}) =>
  serverRequest("POST", `/v2/group-permissions/${groupId}/granular-permissions/tooljet-db`, tjdbRowBody(groupId, options));

export const grantTjdb = (groupId, options = {}) =>
  addTjdbRow(groupId, options).then((response) => {
    expect(response.status, `grant ToolJet Database: ${String(JSON.stringify(response.body ?? null)).slice(0, 200)}`).to.eq(201);
  });

/**
 * @tjOp    groups · update or delete a ToolJet Database row (yields the raw response)
 * @tjUsage updateTjdbRow(rowId, body) · deleteTjdbRow(rowId)
 */
export const updateTjdbRow = (rowId, body) =>
  serverRequest("PUT", `/v2/group-permissions/granular-permissions/tooljet-db/${rowId}`, body);

export const deleteTjdbRow = (rowId) =>
  serverRequest("DELETE", `/v2/group-permissions/granular-permissions/tooljet-db/${rowId}`);

/**
 * @tjOp    groups · set a group's workspace-level ToolJet Database Create and Delete
 * @tjUsage setMasters(group.name, { create: true, delete: false })
 */
export const setMasters = (groupName, { create, delete: canDelete }) =>
  cy.apiUpdateGroupPermission(groupName, { tjdbCreate: create, tjdbDelete: canDelete });

/**
 * @tjOp    assert · read a group back: Create/Delete flags and that each expected ToolJet Database row is saved (rows: [] means none)
 * @tjUsage expectGroupSaved(group.id, { create: false, delete: true, rows: [{ tables: [id], level: "edit", restrict: false }] })
 */
export const expectGroupSaved = (groupId, { create, delete: canDelete, rows } = {}) => {
  if (create !== undefined || canDelete !== undefined) {
    groupFlags(groupId).then((group) => {
      if (create !== undefined) expect(group.tjdbCreate, "saved Create").to.eq(create);
      if (canDelete !== undefined) expect(group.tjdbDelete, "saved Delete").to.eq(canDelete);
    });
  }
  if (!rows) return cy.wrap(null, { log: false });
  return tjdbRowsOfGroup(groupId).then((saved) => {
    if (rows.length === 0) expect(saved, "no ToolJet Database rows").to.have.length(0);
    rows.forEach((expected) => {
      const description = JSON.stringify(expected);
      const row = saved.find((candidate) => {
        const picked = candidate.tooljetDbTablesGroupPermission.groupTooljetDbTables.map((pick) => pick.tableId);
        return expected.tables === "all"
          ? candidate.isAll
          : !candidate.isAll &&
              picked.length === expected.tables.length &&
              expected.tables.every((id) => picked.includes(id));
      });
      expect(row, `saved row ${description}`).to.exist;
      const permission = row.tooljetDbTablesGroupPermission;
      expect(permission.canEdit, `${description} Edit`).to.eq(expected.level === "edit");
      expect(permission.canUse, `${description} Build with`).to.eq(expected.level === "buildWith");
      expect(permission.canRunQuery, `${description} query run allowed`).to.eq(!expected.restrict);
    });
    return saved;
  });
};

/**
 * @tjOp    groups · take away the default Builder group's ToolJet Database rights (row, Create, Delete) and read it back
 * @tjUsage turnOffBuilderDefaults()
 */
export const turnOffBuilderDefaults = () =>
  cy.apiGetGroupId("builder").then((builderId) => {
    tjdbRowsOfGroup(builderId).then((rows) => {
      expect(rows, "default Builder group has a ToolJet Database row").to.have.length(1);
      deleteTjdbRow(rows[0].id).its("status").should("be.oneOf", [200, 204]);
    });
    setMasters("builder", { create: false, delete: false });
    expectGroupSaved(builderId, { create: false, delete: false, rows: [] });
  });

/**
 * @tjOp    ui · open the Database page and wait for its table list; or prove the page is closed to the user
 * @tjUsage openDatabasePage() · expectNoDatabasePage()
 */
export const openDatabasePage = () => {
  cy.intercept("GET", "**/api/tooljet-db/organizations/*/tables*").as("tjdbTables");
  cy.then(() => cy.visit(`/${currentWorkspace().slug}/database`));
  return cy.wait("@tjdbTables").then((call) => {
    expect(call.response.statusCode, "Database page table list").to.eq(200);
    return call.response.body;
  });
};

export const expectNoDatabasePage = () => {
  cy.then(() => cy.visit(`/${currentWorkspace().slug}/database`));
  cy.location("pathname").should("not.include", "/database");
  cy.get(commonSelectors.databaseIcon).should("not.exist");
};

/**
 * @tjOp    assert · Database page state: Add table enabled or not, tables listed / hidden, or the empty state
 * @tjUsage expectDatabasePage({ createEnabled: false, tables: [ws.t1.name], hidden: [ws.t2.name] }) · expectDatabasePage({ empty: true })
 */
export const expectDatabasePage = ({ createEnabled, tables = [], hidden = [], empty = false }) => {
  if (createEnabled !== undefined) cy.get(tjdb.addTableButton).should(createEnabled ? "be.enabled" : "be.disabled");
  tables.forEach((name) => cy.get(tjdb.tableItem(name)).should("be.visible"));
  hidden.forEach((name) => cy.get(tjdb.tableItem(name)).should("not.exist"));
  if (empty) cy.get(tjdb.noRecordsText).should("contain.text", "You don't have any tables yet.");
};

/**
 * @tjOp    ui · Database page table actions: open, open its menu, create, add row, add column, delete
 * @tjUsage openTable(name) · openTableMenu(name, tjdb.deleteTableOption) · createTableFromUi(name) · addRowFromUi("x") · addColumnFromUi("extra") · deleteTableFromUi(name)
 */
export const openTable = (name) => {
  cy.get(tjdb.tableItem(name)).scrollIntoView().click();
  cy.get(tjdb.columnHeader("id")).should("be.visible");
};

export const openTableMenu = (name, optionSelector) => {
  openTable(name);
  // the kebab is only rendered while the pointer is over the list item
  cy.get(tjdb.tableItem(name)).trigger("mouseover");
  cy.get(tjdb.tableItem(name)).find(tjdb.tableKebabIcon).click();
  return cy.get(optionSelector);
};

export const confirmMigration = () => {
  cy.get(tjdb.migrationModal).should("be.visible");
  cy.get(tjdb.migrationRun).click();
  cy.get(tjdb.migrationModal).should("not.exist");
};

export const createTableFromUi = (name) => {
  trackTable(name);
  cy.intercept("POST", "**/api/tooljet-db/organizations/*/table").as("createTable");
  cy.get(tjdb.addTableButton).should("be.enabled").click();
  cy.get(tjdb.tableNameInput).type(name);
  cy.get(tjdb.createButton).click();
  return cy.wait("@createTable").then((call) => {
    expect(call.response.statusCode, "create table from the UI").to.eq(201);
    const tableId = call.response.body.result.id;
    return cy.get(tjdb.tableItem(name)).should("be.visible").then(() => tableId);
  });
};

export const addRowFromUi = (value, expectedStatus = 201) => {
  cy.intercept("POST", "**/api/tooljet-db/proxy/**").as("addRow");
  cy.get(tjdb.addNewDataButton).first().click();
  cy.get(tjdb.addNewRowOption).click();
  cy.get(tjdb.rowInput("name")).type(value);
  cy.get(commonSelectors.buttonSelector("Create")).click();
  return cy.wait("@addRow").its("response.statusCode").should("eq", expectedStatus);
};

export const addColumnFromUi = (column) => {
  cy.intercept("POST", "**/api/tooljet-db/organizations/*/table/*/column").as("addColumn");
  cy.get(tjdb.addColumnPlus).click();
  cy.get(tjdb.columnNameInput).type(column);
  cy.get(tjdb.dataTypeDropdown).click();
  cy.contains(tjdb.dropdownOption, /^varchar/).click();
  cy.get(tjdb.createButton).click();
  confirmMigration();
  cy.wait("@addColumn").its("response.statusCode").should("eq", 201);
  cy.get(tjdb.columnHeader(column)).should("exist");
};

export const deleteTableFromUi = (name) => {
  cy.intercept("DELETE", "**/api/tooljet-db/organizations/*/table/*").as("deleteTable");
  openTableMenu(name, tjdb.deleteTableOption).click();
  cy.get(tjdb.deleteTableModal).should("be.visible");
  cy.get(tjdb.deleteTableConfirm).click();
  cy.wait("@deleteTable").its("response.statusCode").should("eq", 200);
  cy.get(tjdb.tableItem(name)).should("not.exist");
};

/**
 * @tjOp    assert · row and table actions for the open table: Add new data enabled or not; table Delete greyed out with no dialog
 * @tjUsage expectRowActions(true) · expectTableDeleteLocked(name)
 */
export const expectRowActions = (allowed) =>
  cy.get(tjdb.addNewDataButton).first().should(allowed ? "be.enabled" : "be.disabled");

export const expectTableDeleteLocked = (name) => {
  openTableMenu(name, tjdb.deleteTableOption).should("have.class", "tj-text-muted").click({ force: true });
  cy.get(tjdb.deleteTableModal).should("not.exist");
};

/**
 * @tjOp    ui · open an app in the editor with its query panel; select a saved query; run its preview (yields the preview response)
 * @tjUsage openEditor(app) · openQuery("q_t1") · previewQuery().then((response) => expectRun(response, name, "ok"))
 */
export const openEditor = (resource) => {
  cy.intercept("GET", `/api/apps/${resource.id}`).as("editorApp");
  cy.then(() => cy.visit(`/${Cypress.env("workspaceId")}/apps/${resource.id}`));
  cy.wait("@editorApp").its("response.statusCode").should("eq", 200);
  cy.get(tjdbQuerySelectors.queriesButton).should("be.visible");
  openQueriesPanel();
};

export const openQuery = (name) => cy.get(tjdbQuerySelectors.queryListItem(name)).click();

const previewRoute = /\/api\/data-queries\/[^/]+\/versions\/[^/]+\/preview/;

export const previewQuery = () => {
  cy.intercept("POST", previewRoute).as("preview");
  cy.get(tjdbQuerySelectors.preview).should("be.enabled").click();
  return cy.wait("@preview").then((call) => ({ status: call.response.statusCode, body: call.response.body }));
};

/**
 * @tjOp    assert · the open query's table picker (or the first joining-table picker) offers these tables and not those
 * @tjUsage expectPicker([ws.t1.name], [ws.t2.name]) · expectPicker([ws.t1.name], [ws.t2.name], { joining: true })
 */
export const expectPicker = (offered, notOffered = [], { joining = false } = {}) => {
  const picker = joining ? tjdbQuerySelectors.joiningPicker : tjdbQuerySelectors.tablePicker;
  cy.get(picker).first().click();
  cy.get(tjdbQuerySelectors.tablePickerMenu).should("be.visible").as("pickerMenu");
  offered.forEach((name) => cy.get("@pickerMenu").should("contain.text", name));
  notOffered.forEach((name) => cy.get("@pickerMenu").should("not.contain.text", name));
  cy.get("body").type("{esc}");
};

/**
 * @tjOp    assert · the open saved query is locked in the editor (details greyed out) or editable; preview state optional
 * @tjUsage expectQueryLocked(true, { previewEnabled: false })
 */
export const expectQueryLocked = (locked, { previewEnabled } = {}) => {
  cy.get(tjdbQuerySelectors.queryDetails).should(locked ? "have.class" : "not.have.class", "disabled");
  if (previewEnabled !== undefined) cy.get(tjdbQuerySelectors.preview).should(previewEnabled ? "be.enabled" : "be.disabled");
};

// a query run answers 201 either way; a refusal is status "failed" with data.type "tj-403"
const refusalText = (body) => {
  const responseBody = body?.data?.responseObject?.responseBody;
  return [body?.message, typeof responseBody === "string" ? responseBody : JSON.stringify(responseBody ?? "")].join(" ");
};

/**
 * @tjOp    assert · true when a run response body is a Restrict refusal for the table
 * @tjUsage calls.some((call) => isRunRestricted(call.response.body, tableName))
 */
export const isRunRestricted = (body, table) =>
  body?.status === "failed" &&
  body?.data?.type === "tj-403" &&
  refusalText(body).includes(tjdbPermissionMessages.restricted(table));

/**
 * @tjOp    assert · a query run (API or intercepted { status, body }) ran ("ok"), was refused by Restrict ("restricted") or was not refused by Restrict ("notRestricted")
 * @tjUsage expectRun(response, ws.t1.name, "restricted")
 */
export const expectRun = (response, table, outcome) => {
  const text = String(JSON.stringify(response.body ?? null)).slice(0, 300);
  if (outcome === "ok") {
    expect(response.status, text).to.be.oneOf([200, 201]);
    expect(response.body.status, text).to.eq("ok");
    return;
  }
  if (outcome === "restricted") {
    expect(response.body.status, `run refused: ${text}`).to.eq("failed");
    expect(response.body.data?.type, "refusal type").to.eq("tj-403");
    expect(refusalText(response.body)).to.include(tjdbPermissionMessages.restricted(table));
    return;
  }
  expect(refusalText(response.body), "not refused by Restrict").not.to.include(tjdbPermissionMessages.restricted(table));
  expect(response.body.data?.type, "no tj-403").not.to.eq("tj-403");
};

/**
 * @tjOp    tooljet-db · call the row proxy for a table in an environment (never fails on non-2xx)
 * @tjUsage tjdbProxy("POST", tableId, envId, { body: { name: "x" } }) · tjdbProxy("PATCH", tableId, envId, { query: "name=eq.a", body })
 */
export const tjdbProxy = (method, tableId, environmentId, { query = "", body } = {}) =>
  serverRequest(method, `/tooljet-db/proxy/${tableId}${query ? `?${query}&` : "?"}environment_id=${environmentId}`, body);

/**
 * @tjOp    tooljet-db · first proxy write after a schema change: retry only while PostgREST answers its schema-cache 409
 * @tjUsage tjdbProxyWriteWhenSchemaReady("POST", tableId, envId, { body: { name: "x" } }).its("status").should("eq", 201)
 */
export const tjdbProxyWriteWhenSchemaReady = (method, tableId, environmentId, options = {}, attemptsLeft = 150) =>
  tjdbProxy(method, tableId, environmentId, options).then((response) => {
    const schemaCacheMiss = response.status === 409 && /schema cache/i.test(JSON.stringify(response.body));
    if (!schemaCacheMiss) return response;
    expect(attemptsLeft, `PostgREST schema cache never picked up table ${tableId}`).to.be.greaterThan(0);
    return tjdbProxyWriteWhenSchemaReady(method, tableId, environmentId, options, attemptsLeft - 1);
  });

/**
 * @tjOp    assert · proxy writes (insert, update, delete) on a table are refused with the access message
 * @tjUsage expectProxyWritesRefused(ws.t2.id, ws.envs.development)
 */
export const expectProxyWritesRefused = (tableId, environmentId) =>
  [
    ["POST", { body: { name: "x" } }],
    ["PATCH", { query: "name=eq.two", body: { name: "y" } }],
    ["DELETE", { query: "name=eq.two" }],
  ].forEach(([method, options]) =>
    tjdbProxy(method, tableId, environmentId, options).then((response) => {
      expect(response.status, method).to.eq(403);
      expect(JSON.stringify(response.body), method).to.include(tjdbPermissionMessages.noAccess);
    })
  );

/**
 * @tjOp    assert · response body as text with JSON-escaped quotes undone, for message checks
 * @tjUsage tjdbBodyText(response.body)
 */
export const tjdbBodyText = (body) => JSON.stringify(body ?? "").replace(/\\"/g, '"');

/**
 * @tjOp    wait · re-read until a condition holds, pacing each read (async webhook runs)
 * @tjUsage pollTjdb(() => cy.apiGetWorkflowExecution(id), (run) => run.executed, "run finished")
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
 * @tjOp    apps · publish, promote the app (and its tables) to production and release it; or open the released app
 * @tjUsage releaseApp(app, ws, [ws.t1, ws.t2]) · openReleasedApp(app)
 */
export const releaseApp = (app, ws, tables) => {
  cy.then(() => apiPublishVersion(app, "v1"));
  tables.forEach((table) => {
    cy.then(() => apiPromote(table.id, ws.envs.development).its("status").should("eq", 201));
    cy.then(() => apiPromote(table.id, ws.envs.staging).its("status").should("eq", 201));
  });
  cy.then(() => apiPromoteAppVersion(app, ws.envs.development).its("status").should("be.oneOf", [200, 201]));
  cy.then(() => apiPromoteAppVersion(app, ws.envs.staging).its("status").should("be.oneOf", [200, 201]));
  cy.then(() => cy.apiReleaseApp(app.name));
};

export const openReleasedApp = (app) =>
  serverRequest("GET", `/apps/${app.id}`).then((response) => cy.visit(`/applications/${response.body.slug}`));

/**
 * @tjOp    groups · let end users view every app (needed to open a released app)
 * @tjUsage letEndUsersViewApps()
 */
export const letEndUsersViewApps = () =>
  cy.apiCreateGranularPermission("end-user", tjdbEntityName("view"), "app", { canView: true }, [], true);

/**
 * @tjOp    workflows · as the logged-in user, build start -> tjdb1 (list rows of a table) -> response; yields { id, name, versionId, versionName, environmentId }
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
 * @tjOp    workflows · click Run in the workflow editor as the logged-in user; yields the trigger result { executionId, executionStatus }
 * @tjUsage runWorkflowFromEditor(workflow).then((result) => …)
 */
export const runWorkflowFromEditor = (workflow) => {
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

/**
 * @tjOp    assert · a workflow run detail was refused by Restrict on the table, or ran
 * @tjUsage expectWorkflowRun(execution, ws.t1.name, "restricted") · expectWorkflowRun(execution, ws.t1.name, "ok")
 */
export const expectWorkflowRun = (execution, table, outcome) => {
  const text = tjdbBodyText(execution);
  if (outcome === "restricted") {
    expect(execution.status, text.slice(0, 300)).not.to.eq("success");
    expect(text, "the run fails with the Restrict message").to.include(tjdbPermissionMessages.restricted(table));
    return;
  }
  expect(text, "the run is not refused by Restrict").not.to.include(tjdbPermissionMessages.restricted(table));
  expect(execution.status, text.slice(0, 300)).to.eq("success");
};

// three copies of the permission modal are mounted; only one is visible
const visible = (selector) => cy.get(selector).filter(":visible").first();

/**
 * @tjOp    ui · the visible copy of a Groups page control (the permission modal is mounted three times)
 * @tjUsage visibleGroupControl(groupsSelector.confimButton).click()
 */
export const visibleGroupControl = visible;

/**
 * @tjOp    ui · open a group's tab on the Groups page (granular tab waits for its rows); open the ToolJet Database add modal
 * @tjUsage openGroup(group.name, groupsSelector.permissionsLink) · openGranular(group.name) · openAddTjdbModal()
 */
export const openGroup = (groupName, tabSelector) => {
  cy.intercept("GET", "**/api/v2/group-permissions/*/granular-permissions").as("granular");
  cy.then(() => cy.visit(`/${currentWorkspace().slug}`));
  navigateToManageGroups();
  // the group list shares one name tooltip that can stay over a neighbouring item; it is not what is under test
  cy.get(groupsSelector.groupLink(groupName)).click({ force: true });
  cy.get(tabSelector).click();
  // the granular tab answers its Add permission menu only once its rows have loaded
  if (tabSelector === groupsSelector.granularLink) cy.wait("@granular");
};

export const openGranular = (groupName) => openGroup(groupName, groupsSelector.granularLink);

export const openAddTjdbModal = () => {
  visible(groupsSelector.addPermissionButton).click();
  visible(tjdbGroupSelectors.addTjdbButton).should("contain.text", "ToolJet Database").click();
  visible(groupsSelector.addEditPermissionModalTitle).should("have.text", "Add ToolJet Database permissions");
};

/**
 * @tjOp    ui · in the open ToolJet Database modal, choose Custom and pick tables; open the row's edit modal
 * @tjUsage pickTables([ws.t1.name]) · openTjdbRowEdit()
 */
export const pickTables = (names) => {
  cy.get(groupsSelector.customRadio).check();
  names.forEach((name) => {
    cy.contains("Select tables..").click({ force: true });
    cy.contains(tjdbGroupSelectors.tablePickerOption, name).click();
  });
  // close the open table list, which covers the confirm button
  visible(groupsSelector.addEditPermissionModalTitle).click();
};

export const openTjdbRowEdit = () => {
  cy.get(tjdbGroupSelectors.tjdbRow).trigger("mouseover");
  cy.get(tjdbGroupSelectors.tjdbRowEditButton).click();
  visible(groupsSelector.addEditPermissionModalTitle).should("have.text", "Edit ToolJet Database permissions");
};

/**
 * @tjOp    apps · create an app (or module) with ToolJet Database queries [name, tableId, options]; yields { id, name, versionId, environmentId, queryIds }
 * @tjUsage createAppWithQueries([["q_t1", ws.t1.id]]).then((app) => app.queryIds.q_t1)
 */
export const createAppWithQueries = (queries, type = "front-end") => {
  const app = { name: tjdbEntityName(type === "module" ? "module" : "app"), queryIds: {} };
  return apiCreateResource(type, app.name).then((resource) => {
    Object.assign(app, resource);
    queries.forEach(([name, tableId, options]) =>
      apiAddTableQuery(app, tableId, name, options).then((id) => (app.queryIds[name] = id))
    );
    return cy.wrap(app);
  });
};

export const listRowsOnPageLoad = { operation: "list_rows", list_rows: {}, runOnPageLoad: true };

/**
 * @tjOp    tooljet-db · saved join of two tables on id, from the first
 * @tjUsage joinOn(ws.t1.id, ws.t2.id)
 */
export const joinOn = (fromId, joinedId) => ({
  operation: "join_tables",
  join_table: {
    from: { name: fromId, type: "Table" },
    joins: [
      {
        joinType: "INNER",
        table: joinedId,
        conditions: {
          operator: "AND",
          conditionsList: [
            {
              operator: "=",
              leftField: { columnName: "id", table: fromId, type: "Column" },
              rightField: { columnName: "id", table: joinedId, type: "Column" },
            },
          ],
        },
      },
    ],
    fields: [{ name: "id", table: fromId }],
  },
});

/**
 * @tjOp    users · a builder with no ToolJet Database rights (Builder defaults off) in a custom group of their own; yields { email, group }
 * @tjUsage builderWithoutTjdbRights().then(({ email, group }) => …)
 */
export const builderWithoutTjdbRights = () => {
  const member = {};
  inviteUser("builder").then((email) => (member.email = email));
  turnOffBuilderDefaults();
  cy.then(() => createGroup([member.email])).then((group) => (member.group = group));
  return cy.wrap(member);
};

/**
 * @tjOp    apps · add a saved workflow query that runs on page load; yields the query id
 * @tjUsage addWorkflowQuery(app, workflow.id)
 */
export const addWorkflowQuery = (app, workflowId) =>
  serverRequest(
    "GET",
    `/data-sources/${Cypress.env("workspaceId")}/environments/${app.environmentId}/versions/${app.versionId}`
  ).then((response) => {
    const workflowSource = response.body.data_sources.find((source) => source.kind === "workflows");
    expect(workflowSource, "the app offers the workflows source").to.exist;
    return serverRequest("POST", `/data-queries/data-sources/${workflowSource.id}/versions/${app.versionId}`, {
      app_id: app.id,
      app_version_id: app.versionId,
      name: "wf_query",
      kind: "workflows",
      options: { workflowId, params: [], runOnPageLoad: true },
      data_source_id: workflowSource.id,
      plugin_id: null,
    }).then((created) => {
      expect(created.status, "add the workflow query").to.eq(201);
      return created.body.id;
    });
  });

/**
 * @tjOp    workflows · as the workflow owner, enable the webhook and call it (sync or async); yields the webhook response
 * @tjUsage triggerWebhook(workflow, owner).then((response) => …) · triggerWebhook(workflow, owner, { async: true })
 */
export const triggerWebhook = (workflow, ownerEmail, { async = false } = {}) => {
  loginAs(ownerEmail);
  cy.then(() => {
    Cypress.env("workflowId", workflow.id);
    Cypress.env("editingVersionId", workflow.versionId);
    Cypress.env("environmentId", workflow.environmentId);
  });
  cy.apiSetWorkflowWebhookEnabled(true);
  return cy.apiGetWorkflowToken().then((token) =>
    cy.apiTriggerWorkflowWebhook({
      idOrName: workflow.id,
      token,
      async,
      qs: { version: workflow.versionName, environment: "development" },
    })
  );
};
