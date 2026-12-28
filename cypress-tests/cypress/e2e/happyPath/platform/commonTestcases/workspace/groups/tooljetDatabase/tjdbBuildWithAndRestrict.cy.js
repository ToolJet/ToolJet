import { commonSelectors } from "Selectors/common";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { apiAddUserToGroup } from "Support/utils/manageGroups";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  createTjdbGroup,
  deleteTjdbGranularRow,
  expectRunNotRestricted,
  expectRunOk,
  expectRunRestricted,
  isRunRestricted,
  listGranularRows,
  loginToTjdbWorkspace,
  narrowBuilderTjdbRow,
  onboardTjdbUser,
  restoreBuilderTjdbRow,
  setupTjdbPermissionTables,
  tjdbEntityName,
  tjdbPermissionMessages,
  tjdbPermissionRequest,
  tjdbProxy,
  tjdbRowsOf,
  tjdbTableName,
  updateTjdbGranularRow,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiAddTableQuery,
  apiCreateResource,
  apiCreateTable,
  apiDropTables,
  apiPromote,
  apiPromoteAppVersion,
  apiPublishVersion,
  apiRunTableQuery,
  apiSelectRows,
  dbQuery,
  plainColumn,
  primaryKeyColumn,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

// source: frontend/src/AppBuilder/QueryManager (header buttons, ToolJet Database operations, join picker, preview)
const queryEditor = {
  preview: '[data-cy="query-preview-button"]',
  previewContent: '[data-cy="preview-content"]',
  tablePicker: '.tooljetdb-table-picker [data-cy="show-ds-popover-button"]',
  joiningPicker: '[data-cy="tjdb-joining-table-picker"]',
  queryDetails: ".tooljetdb-query-details",
  queryListItem: (name) => `[data-cy="list-query-${name}"]`,
  queriesButton: '[data-cy="left-sidebar-queries-button"]',
};

// a viewer runs /data-queries/:id/run; the editor runs /data-queries/:id/versions/:vid/run
const queryRunRoute = /\/api\/data-queries\/[^/]+(\/versions\/[^/]+)?\/run/;
const previewRoute = /\/api\/data-queries\/[^/]+\/versions\/[^/]+\/preview/;
const runOnPageLoad = (operation = { operation: "list_rows", list_rows: {} }) => ({ ...operation, runOnPageLoad: true });

describe("ToolJet Database — Build with and Restrict query run", () => {
  let ctx;
  let builder;
  let builderId;
  let group;
  let app;
  let tables;

  const restrictFor = (groupId, tableIds) =>
    addTjdbGranularRow(groupId, { canRunQuery: false, tableIds }).its("status").should("eq", 201);

  const openEditor = (resource) => {
    cy.intercept("GET", `/api/apps/${resource.id}`).as("app");
    cy.visit(`/${Cypress.env("workspaceId")}/apps/${resource.id}`);
    cy.wait("@app");
    cy.get(queryEditor.queriesButton).should("be.visible");
    openQueriesPanel();
  };

  const openDatabasePage = () => cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}/database`);

  const releaseApp = () => {
    cy.then(() => apiPublishVersion(app, "v1"));
    // the app's tables must exist in each environment before the version can move there
    [ctx.t1, ctx.t2].forEach((table) => {
      cy.then(() => apiPromote(table.id, ctx.envs.development).its("status").should("eq", 201));
      cy.then(() => apiPromote(table.id, ctx.envs.staging).its("status").should("eq", 201));
    });
    cy.then(() => apiPromoteAppVersion(app, ctx.envs.development).its("status").should("be.oneOf", [200, 201]));
    cy.then(() => apiPromoteAppVersion(app, ctx.envs.staging).its("status").should("be.oneOf", [200, 201]));
    cy.then(() => cy.apiReleaseApp(app.name));
  };

  beforeEach(() => {
    setupTjdbPermissionTables(["one", "two"]).then((setup) => {
      ctx = setup;
      tables = [setup.t1.name, setup.t2.name];
    });
    cy.skipWalkthrough();
    const appName = tjdbEntityName("app");
    apiCreateResource("front-end", appName).then((resource) => (app = { ...resource, name: appName }));
    onboardTjdbUser("builder").then((email) => (builder = email));
    cy.then(() => createTjdbGroup()).then((created) => (group = created));
    cy.then(() => apiAddUserToGroup(group.id, builder)).then((id) => (builderId = id));
  });

  afterEach(() => {
    restoreBuilderTjdbRow();
    cy.then(() => apiDropTables(tables || []));
    archiveTjdbPermissionWorkspace();
  });

  it("should offer only the Build with table in the query editor and run it in preview", () => {
    narrowBuilderTjdbRow();
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    apiAddTableQuery(app, ctx.t1.id, "q_t1").then(() => {
      openEditor(app);
      cy.get(queryEditor.queryListItem("q_t1")).click();
      cy.get(queryEditor.tablePicker).click();
      cy.get(queryEditor.tablePicker).parent().should("contain.text", ctx.t1.name).and("not.contain.text", ctx.t2.name);
      cy.get("body").type("{esc}");
      cy.intercept("POST", previewRoute).as("preview");
      cy.get(queryEditor.preview).click();
      cy.wait("@preview").then((call) => {
        expectRunOk({ status: call.response.statusCode, body: call.response.body });
        expect(call.response.body.data.map((row) => row.name)).to.deep.eq(["one"]);
      });
      cy.get(queryEditor.previewContent).should("contain.text", "one");
    });
  });

  it("should offer only usable tables in the joining-table picker", () => {
    narrowBuilderTjdbRow();
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    apiAddTableQuery(app, ctx.t1.id, "q_join", {
      operation: "join_tables",
      join_table: {
        joins: [{ conditions: {}, joinType: "INNER", table: ctx.t1.id }],
        from: { name: ctx.t1.id, type: "Table" },
        fields: [],
      },
    }).then(() => {
      openEditor(app);
      cy.get(queryEditor.queryListItem("q_join")).click();
      cy.get(queryEditor.joiningPicker).first().click();
      cy.get(queryEditor.joiningPicker).first().parent().should("contain.text", ctx.t1.name).and("not.contain.text", ctx.t2.name);
    });
  });

  it("should lock a saved query on a non-usable table yet run it in the released app", () => {
    let queryId;
    let endUser;
    apiAddTableQuery(app, ctx.t2.id, "q_t2", runOnPageLoad()).then((id) => (queryId = id));
    onboardTjdbUser("end-user").then((email) => (endUser = email));
    cy.apiCreateGranularPermission("end-user", tjdbEntityName("view"), "app", { canView: true }, [], true);
    narrowBuilderTjdbRow();
    loginToTjdbWorkspace(builder);
    openEditor(app);
    cy.get(queryEditor.queryListItem("q_t2")).click();
    cy.get(queryEditor.preview).should("be.disabled");
    cy.get(queryEditor.queryDetails).should("have.class", "disabled");
    loginToTjdbWorkspace();
    cy.then(() => {
      apiPublishVersion(app, "v1");
      apiPromoteAppVersion(app, ctx.envs.development);
    });
    cy.then(() => apiRunTableQuery(app, queryId, ctx.envs.production)).then((response) =>
      expectRunNotRestricted(response, ctx.t2.name)
    );
    cy.then(() => loginToTjdbWorkspace(endUser));
    cy.then(() => apiRunTableQuery(app, queryId, ctx.envs.production)).then((response) => {
      // Build with is an editor rule only: the end user's run is never refused for it
      expect(response.body.data?.type, "end user run is not blocked by Build with").not.to.eq("tj-403");
    });
  });

  it("should lock a saved query once its group row is deleted and still run it in the released app", () => {
    let queryId;
    let endUser;
    apiAddTableQuery(app, ctx.t1.id, "q_lock", runOnPageLoad()).then((id) => (queryId = id));
    onboardTjdbUser("end-user").then((email) => (endUser = email));
    cy.apiCreateGranularPermission("end-user", tjdbEntityName("view"), "app", { canView: true }, [], true);
    narrowBuilderTjdbRow();
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    openEditor(app);
    cy.get(queryEditor.queryListItem("q_lock")).click();
    cy.get(queryEditor.preview).should("be.enabled");
    cy.get(queryEditor.queryDetails).should("not.have.class", "disabled");
    loginToTjdbWorkspace();
    listGranularRows(group.id).then((granular) =>
      deleteTjdbGranularRow(tjdbRowsOf(granular)[0].id).its("status").should("be.oneOf", [200, 204])
    );
    loginToTjdbWorkspace(builder);
    openEditor(app);
    cy.get(queryEditor.queryListItem("q_lock")).click();
    cy.get(queryEditor.preview).should("be.enabled");
    cy.get(queryEditor.queryDetails).should("have.class", "disabled");
    loginToTjdbWorkspace();
    cy.then(() => {
      apiPublishVersion(app, "v1");
      apiPromoteAppVersion(app, ctx.envs.development);
    });
    cy.then(() => loginToTjdbWorkspace(endUser));
    cy.then(() => apiRunTableQuery(app, queryId, ctx.envs.production)).then((response) => {
      expectRunNotRestricted(response, ctx.t1.name);
      expect(response.body.data?.type, "released app run is not blocked by Build with").not.to.eq("tj-403");
    });
  });

  it("should lock the whole saved join once only the joined table loses Build with", () => {
    narrowBuilderTjdbRow();
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id, ctx.t2.id] }).its("status").should("eq", 201);
    apiAddTableQuery(app, ctx.t1.id, "q_joined", {
      operation: "join_tables",
      join_table: {
        from: { name: ctx.t1.id, type: "Table" },
        joins: [
          {
            joinType: "INNER",
            table: ctx.t2.id,
            conditions: {
              operator: "AND",
              conditionsList: [
                {
                  operator: "=",
                  leftField: { columnName: "id", table: ctx.t1.id, type: "Column" },
                  rightField: { columnName: "id", table: ctx.t2.id, type: "Column" },
                },
              ],
            },
          },
        ],
        fields: [{ name: "id", table: ctx.t1.id }],
      },
    });
    loginToTjdbWorkspace(builder);
    openEditor(app);
    cy.get(queryEditor.queryListItem("q_joined")).click();
    cy.get(queryEditor.preview).should("be.enabled");
    cy.get(queryEditor.queryDetails).should("not.have.class", "disabled");
    loginToTjdbWorkspace();
    listGranularRows(group.id).then((granular) => {
      const row = tjdbRowsOf(granular)[0];
      const joinedPick = row.tooljetDbTablesGroupPermission.groupTooljetDbTables.find((pick) => pick.tableId === ctx.t2.id);
      updateTjdbGranularRow(row.id, {
        isAll: false,
        actions: { canEdit: false, canUse: true, canRunQuery: true },
        resourcesToAdd: [],
        resourcesToDelete: [{ id: joinedPick.id, tableId: ctx.t2.id }],
      })
        .its("status")
        .should("be.oneOf", [200, 201]);
    });
    loginToTjdbWorkspace(builder);
    openEditor(app);
    cy.get(queryEditor.queryListItem("q_joined")).click();
    cy.get(queryEditor.preview).should("be.enabled");
    cy.get(queryEditor.queryDetails).should("have.class", "disabled");
  });

  it("should refuse a foreign key to a table without Build with and allow it with Build with", () => {
    narrowBuilderTjdbRow();
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: true, tjdbDelete: false });
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    const child = tjdbTableName("fk");
    cy.then(() => tables.unshift(child));
    const tableWithForeignKey = (target) => ({
      table_name: child,
      columns: [primaryKeyColumn, plainColumn("parent_id", "integer")],
      foreign_keys: [
        {
          column_names: ["parent_id"],
          referenced_table_name: target.name,
          referenced_column_names: ["id"],
          on_delete: "NO ACTION",
          on_update: "NO ACTION",
        },
      ],
    });
    tooljetDatabaseRequest("POST", "/table", tableWithForeignKey(ctx.t2)).its("status").should("eq", 403);
    openDatabasePage();
    cy.get(tjdb.addTableButton).click();
    cy.get(tjdb.tableNameInput).type(tjdbTableName("ui"));
    cy.contains("Add relation").click();
    cy.get('[data-cy="show-ds-popover-button"]').eq(2).click();
    cy.get(".popover").should("contain.text", ctx.t1.name).and("not.contain.text", ctx.t2.name);
    loginToTjdbWorkspace();
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t2.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    tooljetDatabaseRequest("POST", "/table", tableWithForeignKey(ctx.t2)).its("status").should("eq", 201);
  });

  it("should show a just-created table in the query editor without a reload", () => {
    narrowBuilderTjdbRow();
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: true, tjdbDelete: false });
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    apiAddTableQuery(app, ctx.t1.id, "q_new");
    openEditor(app);
    const fresh = tjdbTableName("fresh");
    cy.then(() => tables.push(fresh));
    // "Add new table" moves to the Database page inside the app shell, no full page load
    cy.get(queryEditor.queryListItem("q_new")).click();
    cy.get(queryEditor.tablePicker).click();
    cy.contains("Add new table").click();
    cy.get(tjdb.addTableButton).click();
    cy.get(tjdb.tableNameInput).clear().type(fresh);
    cy.get(commonSelectors.buttonSelector("Create")).click();
    cy.get(tjdb.tableItem(fresh), { timeout: 20000 }).should("be.visible");
    cy.go("back");
    cy.get(queryEditor.queriesButton, { timeout: 30000 }).should("be.visible");
    openQueriesPanel();
    cy.get(queryEditor.queryListItem("q_new"), { timeout: 30000 }).click();
    cy.get(queryEditor.tablePicker).click();
    cy.get(".popover").should("contain.text", fresh);
  });

  it("should show the restricted message to an end user in the released app and run the other table", () => {
    let endUser;
    onboardTjdbUser("end-user").then((email) => (endUser = email));
    cy.apiCreateGranularPermission("end-user", tjdbEntityName("view"), "app", { canView: true }, [], true);
    apiAddTableQuery(app, ctx.t1.id, "q_r1", runOnPageLoad());
    apiAddTableQuery(app, ctx.t2.id, "q_r2", runOnPageLoad());
    cy.apiGetGroupId("end-user").then((endUserGroupId) => restrictFor(endUserGroupId, [ctx.t1.id]));
    releaseApp();
    cy.then(() => loginToTjdbWorkspace(endUser));
    cy.intercept("POST", queryRunRoute).as("run");
    tjdbPermissionRequest("GET", `/apps/${app.id}`).then((response) => cy.visit(`/applications/${response.body.slug}`));
    cy.wait("@run");
    cy.wait("@run");
    cy.get("@run.all").then((calls) => {
      const bodies = calls.map((call) => call.response.body || {});
      expect(bodies.some((body) => isRunRestricted(body, ctx.t1.name)), "the restricted table's query is refused").to.eq(
        true
      );
      expect(bodies.some((body) => body.status === "ok"), "the other table's query runs").to.eq(true);
    });
    cy.contains(tjdbPermissionMessages.restricted(ctx.t1.name)).should("be.visible");
  });

  it("should show the restricted message in the editor query panel for a builder", () => {
    restrictFor(group.id, [ctx.t1.id]);
    apiAddTableQuery(app, ctx.t1.id, "q_b1");
    loginToTjdbWorkspace(builder);
    openEditor(app);
    cy.get(queryEditor.queryListItem("q_b1")).click();
    cy.intercept("POST", previewRoute).as("preview");
    cy.get(queryEditor.preview).click();
    cy.wait("@preview").then((call) => expectRunRestricted({ body: call.response.body }, ctx.t1.name));
    cy.contains(tjdbPermissionMessages.restricted(ctx.t1.name)).should("be.visible");
  });

  it("should let Restrict win over Edit on all tables from the Builder group", () => {
    restrictFor(group.id, [ctx.t1.id]);
    apiAddTableQuery(app, ctx.t1.id, "q_deny").then((queryId) => {
      loginToTjdbWorkspace(builder);
      apiRunTableQuery(app, queryId, ctx.envs.development).then((response) => expectRunRestricted(response, ctx.t1.name));
      // Restrict is about query runs: Edit on the Database page still works
      tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "edit-ok" } }).its("status").should("eq", 201);
    });
  });

  it("should never restrict an admin who is in the restricting group", () => {
    restrictFor(group.id, [ctx.t1.id]);
    cy.then(() => apiAddUserToGroup(group.id, "dev@tooljet.io"));
    apiAddTableQuery(app, ctx.t1.id, "q_admin").then((queryId) => {
      apiRunTableQuery(app, queryId, ctx.envs.development).then((response) => {
        expectRunOk(response);
        expect(response.body.data.map((row) => row.name)).to.deep.eq(["one"]);
      });
    });
  });

  it("should restrict a join on the restricted table and a SQL query naming it", () => {
    restrictFor(group.id, [ctx.t1.id]);
    apiAddTableQuery(app, ctx.t2.id, "q_join", {
      operation: "join_tables",
      join_table: {
        from: { name: ctx.t2.id, type: "Table" },
        joins: [
          {
            joinType: "INNER",
            table: ctx.t1.id,
            conditions: {
              operator: "AND",
              conditionsList: [
                {
                  operator: "=",
                  leftField: { columnName: "id", table: ctx.t2.id, type: "Column" },
                  rightField: { columnName: "id", table: ctx.t1.id, type: "Column" },
                },
              ],
            },
          },
        ],
        fields: [{ name: "id", table: ctx.t2.id }],
      },
    }).then((joinQueryId) => {
      apiAddTableQuery(app, ctx.t2.id, "q_sql", {
        operation: "sql_execution",
        sql_execution: { sqlQuery: `SELECT * FROM "${ctx.t1.name}"` },
      }).then((sqlQueryId) => {
        loginToTjdbWorkspace(builder);
        [joinQueryId, sqlQueryId].forEach((queryId) =>
          apiRunTableQuery(app, queryId, ctx.envs.development).then((response) =>
            expectRunRestricted(response, ctx.t1.name)
          )
        );
      });
    });
  });

  it("should restrict a module query on the table for an end user", () => {
    let endUser;
    onboardTjdbUser("end-user").then((email) => (endUser = email));
    apiCreateResource("module", tjdbEntityName("module")).then((module) => {
      apiAddTableQuery(module, ctx.t1.id, "m_t1").then((queryId) => {
        cy.apiGetGroupId("end-user").then((endUserGroupId) => restrictFor(endUserGroupId, [ctx.t1.id]));
        cy.then(() => loginToTjdbWorkspace(endUser));
        apiRunTableQuery(module, queryId, ctx.envs.development).then((response) =>
          expectRunRestricted(response, ctx.t1.name)
        );
      });
    });
  });

  it("should not restrict a public app run without a signed-in user", () => {
    apiAddTableQuery(app, ctx.t1.id, "q_public").then((queryId) => {
      cy.apiGetGroupId("end-user").then((endUserGroupId) => restrictFor(endUserGroupId, [ctx.t1.id]));
      cy.apiMakeAppPublic(app.id);
      cy.clearCookies();
      cy.request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/data-queries/${queryId}/versions/${app.versionId}/run/${ctx.envs.development}`,
        failOnStatusCode: false,
        body: {},
      }).then((response) => expectRunNotRestricted(response, ctx.t1.name));
    });
  });

  it("should let a restricted builder still read the table on the Database page", () => {
    restrictFor(group.id, [ctx.t1.id]);
    apiAddTableQuery(app, ctx.t1.id, "q_read").then((queryId) => {
      loginToTjdbWorkspace(builder);
      apiRunTableQuery(app, queryId, ctx.envs.development).then((response) => expectRunRestricted(response, ctx.t1.name));
      tjdbProxy("GET", ctx.t1.id, ctx.envs.development).its("status").should("eq", 200);
      openDatabasePage();
      cy.get(tjdb.tableItem(ctx.t1.name)).click();
      cy.get(tjdb.columnCells("name")).should("contain.text", "one");
    });
  });

  it("should keep Restrict inside its workspace in both directions", () => {
    const firstWorkspaceId = Cypress.env("tjdbPermissionWorkspace").id;
    const secondSlug = tjdbEntityName("ws2");
    const secondBuilder = `${tjdbEntityName("w2-builder")}@example.com`;
    let secondWorkspaceId;
    let secondGroup;
    let secondApp;
    let secondQueryId;
    let firstQueryId;

    apiAddTableQuery(app, ctx.t1.id, "q_w1").then((id) => (firstQueryId = id));
    cy.apiLogin();
    cy.apiCreateWorkspace(secondSlug, secondSlug).then((response) => (secondWorkspaceId = response.body.organization_id));
    // the second workspace has a table with the same name, its own builder and app, and restricts every table
    cy.then(() => cy.apiLogin(undefined, undefined, secondWorkspaceId));
    cy.then(() => apiCreateTable(ctx.t1.name)).then((tableId) => {
      apiCreateResource("front-end", tjdbEntityName("w2-app")).then((resource) => {
        secondApp = resource;
        apiAddTableQuery(resource, tableId, "q_w2").then((id) => (secondQueryId = id));
      });
    });
    cy.then(() => cy.apiFullUserOnboarding("tjdb perm w2 builder", secondBuilder, "builder"));
    cy.then(() => cy.apiLogin(undefined, undefined, secondWorkspaceId));
    cy.then(() => createTjdbGroup()).then((created) => (secondGroup = created));
    cy.then(() => addTjdbGranularRow(secondGroup.id, { canRunQuery: false, isAll: true }).its("status").should("eq", 201));

    // second → first: the first workspace's builder is put into the restricting group by hand
    cy.then(() => dbQuery(`INSERT INTO group_users (user_id, group_id) VALUES ('${builderId}', '${secondGroup.id}')`));
    cy.then(() => loginToTjdbWorkspace(builder));
    cy.then(() => apiRunTableQuery(app, firstQueryId, ctx.envs.development)).then(expectRunOk);

    // first → second: a Restrict in the first workspace does not reach the second workspace's builder
    cy.then(() => loginToTjdbWorkspace());
    cy.then(() => restrictFor(group.id, [ctx.t1.id]));
    cy.then(() =>
      dbQuery(
        `INSERT INTO group_users (user_id, group_id) SELECT id, '${group.id}' FROM users WHERE email = '${secondBuilder}'`
      )
    );
    cy.then(() => cy.apiLogin(secondBuilder, undefined, secondWorkspaceId));
    cy.then(() => getSecondWorkspaceEnvironment()).then((developmentId) =>
      apiRunTableQuery(secondApp, secondQueryId, developmentId).then((response) =>
        expectRunNotRestricted(response, ctx.t1.name)
      )
    );

    // control: the first workspace's own Restrict refuses its builder
    cy.then(() => loginToTjdbWorkspace(builder));
    cy.then(() => apiRunTableQuery(app, firstQueryId, ctx.envs.development)).then((response) =>
      expectRunRestricted(response, ctx.t1.name)
    );

    cy.then(() => dbQuery(`DELETE FROM group_users WHERE user_id = '${builderId}' AND group_id = '${secondGroup.id}'`));
    cy.then(() => dbQuery(`DELETE FROM group_users WHERE group_id = '${group.id}' AND user_id IN (SELECT id FROM users WHERE email = '${secondBuilder}')`));
    cy.then(() => cy.apiLogin(undefined, undefined, secondWorkspaceId));
    cy.then(() => apiDropTables([ctx.t1.name]));
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(secondWorkspaceId));
    cy.then(() => cy.apiLogin(undefined, undefined, firstWorkspaceId));

    function getSecondWorkspaceEnvironment() {
      return cy.apiGetEnvironments().then((environments) => {
        const byPriority = [...environments].sort((a, b) => a.priority - b.priority);
        return byPriority[0].id;
      });
    }
  });

  it("should refuse an end user calling the proxy without an app query", () => {
    let endUser;
    onboardTjdbUser("end-user").then((email) => (endUser = email));
    cy.then(() => loginToTjdbWorkspace(endUser));
    tjdbProxy("GET", ctx.t1.id, ctx.envs.development).its("status").should("eq", 403);
    tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "x" } }).its("status").should("eq", 403);
    loginToTjdbWorkspace();
    apiSelectRows(ctx.t1.id, ctx.envs.development).then((rows) => expect(rows).to.have.length(1));
  });
});
