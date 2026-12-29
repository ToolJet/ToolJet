import { commonSelectors } from "Selectors/common";
import { tjdbExportSelectors, tjdbPageSelectors, tjdbQuerySelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { commonText } from "Texts/common";
import { exportAppModalText } from "Texts/platform/exportImport";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { selectAppCardOption } from "Support/utils/common";
import {
  addColumnFromUi,
  addRowFromUi,
  addWorkflowQuery,
  builderWithoutTjdbRights,
  buildTjdbListWorkflow,
  cleanupWorkspace,
  confirmMigration,
  createAppWithQueries,
  createGroup,
  createTableFromUi,
  deleteTableFromUi,
  deleteTjdbRow,
  expectDatabasePage,
  expectGroupSaved,
  expectNoDatabasePage,
  expectPicker,
  expectProxyWritesRefused,
  expectQueryLocked,
  expectRowActions,
  expectRun,
  expectTableDeleteLocked,
  expectWorkflowRun,
  grantTjdb,
  inviteUser,
  isRunRestricted,
  joinOn,
  letEndUsersViewApps,
  listRowsOnPageLoad,
  loginAs,
  openDatabasePage,
  openEditor,
  openQuery,
  openReleasedApp,
  openTable,
  openTableMenu,
  pollTjdb,
  previewQuery,
  releaseApp,
  runWorkflowFromEditor,
  setMasters,
  setupWorkspace,
  tjdbBodyText,
  tjdbPermissionMessages,
  tjdbPermissionRequest,
  tjdbProxy,
  tjdbProxyWriteWhenSchemaReady,
  tjdbRowsOfGroup,
  tjdbTableName,
  trackTable,
  triggerWebhook,
  turnOffBuilderDefaults,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiAddColumn,
  apiBaselineReport,
  apiColumnNames,
  apiCreateTable,
  apiDeleteResource,
  apiDependents,
  apiMigrations,
  apiPromote,
  apiPromoteAppVersion,
  apiPublishVersion,
  apiRawSqlMigration,
  apiRepairBaseline,
  apiRunTableQuery,
  apiSeedSql,
  apiSelectRows,
  apiWaitForTableInProxy,
  dbQuery,
  plainColumn,
  primaryKeyColumn,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

// a viewer runs /data-queries/:id/run; the editor runs /data-queries/:id/versions/:vid/run
const queryRunRoute = /\/api\/data-queries\/[^/]+(\/versions\/[^/]+)?\/run/;
const adminEmail = "dev@tooljet.io";

const tableWithForeignKey = (name, target) => ({
  table_name: name,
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

const bulkUploadAs = (tableName, environmentId) =>
  cy.getAuthHeaders().then((headers) => {
    const form = new FormData();
    form.append("file", new Blob(["name\nx\n"], { type: "text/csv" }), "rows.csv");
    return cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/tooljet-db/organizations/${Cypress.env("workspaceId")}/table/${tableName}/bulk-upload?environment_id=${environmentId}`,
      headers,
      body: form,
      failOnStatusCode: false,
    });
  });

const openHistoryDrawer = () => {
  cy.get(tjdb.historyButton).click();
  cy.get(tjdb.drawer).should("be.visible");
};

describe("ToolJet Database — custom group permissions", () => {
  afterEach(() => cleanupWorkspace());

  it("should let a Create-only builder create a table, edit it as its creator, and not delete it", () => {
    setupWorkspace().then((ws) => {
      builderWithoutTjdbRights().then(({ email: builder, group }) => {
        setMasters(group.name, { create: true, delete: false });
        expectGroupSaved(group.id, { create: true, delete: false, rows: [] });

        loginAs(builder);
        openDatabasePage();
        expectDatabasePage({ createEnabled: true, hidden: [ws.t1.name, ws.t2.name], empty: true });
        const own = tjdbTableName("own");
        createTableFromUi(own).then((ownId) => {
          expectDatabasePage({ tables: [own], hidden: [ws.t1.name, ws.t2.name] });
          apiWaitForTableInProxy(ownId, ws.envs.development);
          apiAddColumn(own, plainColumn("code")).its("status").should("eq", 201);
          tjdbProxyWriteWhenSchemaReady("POST", ownId, ws.envs.development, { body: { code: "mine" } })
            .its("status")
            .should("eq", 201);
          expectTableDeleteLocked(own);
          tooljetDatabaseRequest("DELETE", `/table/${own}`).its("status").should("eq", 403);

          // creator edit follows the role: gone as an end user, back as a builder
          loginAs();
          cy.apiUpdateUserRole(builder, "end-user");
          loginAs(builder);
          expectNoDatabasePage();
          tjdbProxy("POST", ownId, ws.envs.development, { body: { code: "demoted" } }).its("status").should("eq", 403);
          loginAs();
          cy.apiUpdateUserRole(builder, "builder");
          loginAs(builder);
          openDatabasePage();
          expectDatabasePage({ tables: [own] });
          tjdbProxy("POST", ownId, ws.envs.development, { body: { code: "promoted" } }).its("status").should("eq", 201);

          loginAs();
          tooljetDatabaseRequest("DELETE", `/table/${own}`).its("status").should("eq", 200);
        });
      });
    });
  });

  it("should give a Delete-only builder a read-only view of every table and let them delete one", () => {
    setupWorkspace().then((ws) => {
      builderWithoutTjdbRights().then(({ email: builder, group }) => {
        setMasters(group.name, { create: false, delete: true });
        expectGroupSaved(group.id, { create: false, delete: true, rows: [] });

        loginAs(builder);
        apiBaselineReport().its("status").should("eq", 200);
        apiMigrations(ws.t2.id).its("status").should("eq", 200);
        apiDependents(ws.t2.id).its("status").should("eq", 200);
        tooljetDatabaseRequest("POST", "/table", {
          table_name: tjdbTableName("nope"),
          columns: [primaryKeyColumn],
          foreign_keys: [],
        })
          .its("status")
          .should("eq", 403);

        openDatabasePage();
        expectDatabasePage({ createEnabled: false, tables: [ws.t1.name, ws.t2.name] });
        // the migration chain loads when a table is selected
        cy.intercept("GET", "**/api/tooljet-db/organizations/*/table/*/migrations").as("migrations");
        openTable(ws.t2.name);
        cy.wait("@migrations").its("response.statusCode").should("eq", 200);
        cy.get(tjdb.columnCells("name")).should("contain.text", "two");
        expectRowActions(false);
        openHistoryDrawer();
        cy.get(tjdb.drawerRow).should("have.length.at.least", 1);
        cy.get(tjdb.newMigrationButton).should("not.exist");
        cy.contains(tjdbPageSelectors.textButton, "Run in staging").should("not.exist");

        openDatabasePage();
        cy.get(tjdb.searchIcon).click();
        cy.get(tjdb.searchInput).type(ws.t1.name);
        expectDatabasePage({ tables: [ws.t1.name], hidden: [ws.t2.name] });

        // the proxy read stays open without Edit (CSV export); every write route is refused
        tjdbProxy("GET", ws.t2.id, ws.envs.development).its("status").should("eq", 200);
        apiSeedSql(ws.t2.id, "INSERT INTO {{self}} (name) VALUES ('x')", ws.envs.development)
          .its("status")
          .should("eq", 403);
        bulkUploadAs(ws.t2.name, ws.envs.development).its("status").should("eq", 403);
        apiRawSqlMigration(ws.t1.id, 'ALTER TABLE "{{self}}" ADD COLUMN x integer').its("status").should("eq", 403);
        apiRepairBaseline(ws.t1.id).its("status").should("eq", 403);

        openDatabasePage();
        deleteTableFromUi(ws.t2.name);

        loginAs();
        apiColumnNames(ws.t1.name, ws.envs.development).should("not.include", "x");
        apiSelectRows(ws.t1.id, ws.envs.development).then((rows) => expect(rows).to.have.length(1));
        tooljetDatabaseRequest("GET", "/tables").then((response) =>
          expect(response.body.result.map((table) => table.table_name)).not.to.include(ws.t2.name)
        );
      });
    });
  });

  it("should list only the table with Edit, let the builder change its rows and columns, and refuse the other table", () => {
    setupWorkspace().then((ws) => {
      builderWithoutTjdbRights().then(({ email: builder, group }) => {
        grantTjdb(group.id, { tables: [ws.t1.id], level: "edit" });
        grantTjdb(group.id, { tables: [ws.t2.id], level: "buildWith" });
        expectGroupSaved(group.id, {
          rows: [
            { tables: [ws.t1.id], level: "edit" },
            { tables: [ws.t2.id], level: "buildWith" },
          ],
        });

        loginAs(builder);
        // the Database page list is built from the session payload
        tjdbPermissionRequest("GET", "/authorize").then((response) => {
          expect(response.status).to.eq(200);
          const permissions = response.body.tooljet_db_group_permissions;
          expect(permissions).to.have.all.keys("editable_tables_id", "is_all_editable", "usable_tables_id", "is_all_usable");
          expect(permissions.is_all_editable).to.eq(false);
          expect(permissions.editable_tables_id).to.deep.eq([ws.t1.id]);
          expect(permissions.usable_tables_id).to.include(ws.t2.id);
        });
        openDatabasePage();
        expectDatabasePage({ tables: [ws.t1.name], hidden: [ws.t2.name] });
        openTable(ws.t1.name);
        addRowFromUi("by-builder");
        cy.reload();
        cy.get(tjdb.tableItem(ws.t1.name)).click();
        cy.get(tjdb.columnCells("name")).should("contain.text", "by-builder");
        addColumnFromUi("extra");
        apiColumnNames(ws.t1.name, ws.envs.development).should("include", "extra");

        tooljetDatabaseRequest("POST", `/table/${ws.t2.name}/column`, { column: plainColumn("extra") })
          .its("status")
          .should("eq", 403);
        tooljetDatabaseRequest("DELETE", `/table/${ws.t2.name}/column/name`).its("status").should("eq", 403);
        tjdbProxy("GET", ws.t2.id, ws.envs.development).its("status").should("eq", 200);
        expectProxyWritesRefused(ws.t2.id, ws.envs.development);

        // the admin removes Edit while the builder's page is still open
        loginAs();
        tjdbRowsOfGroup(group.id).then((rows) =>
          deleteTjdbRow(rows.find((row) => row.tooljetDbTablesGroupPermission.canEdit).id)
            .its("status")
            .should("eq", 200)
        );
        loginAs(builder);
        addRowFromUi("late", 403);
        cy.contains(tjdbPermissionMessages.noAccess).should("be.visible");
        cy.reload();
        cy.get(tjdb.tableItem(ws.t1.name)).should("not.exist");

        loginAs();
        apiSelectRows(ws.t2.id, ws.envs.development).then((rows) =>
          expect(rows.map((row) => row.name)).to.deep.eq(["two"])
        );
      });
    });
  });

  it("should keep Edit on a renamed table and let the builder promote only that table", () => {
    setupWorkspace().then((ws) => {
      builderWithoutTjdbRights().then(({ email: builder, group }) => {
        grantTjdb(group.id, { tables: [ws.t1.id], level: "edit" });
        expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "edit" }] });

        loginAs(builder);
        apiPromote(ws.t2.id, ws.envs.development).its("status").should("eq", 403);
        openDatabasePage();
        openTable(ws.t1.name);
        openHistoryDrawer();
        cy.intercept("POST", "**/api/tooljet-db/organizations/*/table/*/promote").as("promote");
        // the first click opens the promote preview, the second runs it
        cy.contains(tjdbPageSelectors.textButton, "Run in staging").click();
        cy.contains(tjdbPageSelectors.textButton, "Run in staging").click();
        cy.wait("@promote").then((call) => {
          expect(call.response.statusCode).to.eq(201);
          expect(call.response.body.result.promoted_to).to.eq("staging");
        });

        // the grant is keyed by table id, so it survives a rename
        const renamed = tjdbTableName("t1r");
        trackTable(renamed);
        openDatabasePage();
        cy.intercept("PATCH", "**/api/tooljet-db/organizations/*/table/*").as("renameTable");
        openTableMenu(ws.t1.name, tjdb.renameTableOption).click();
        cy.get(tjdb.tableNameInput).should("have.value", ws.t1.name);
        cy.get(tjdb.tableNameInput).clear().type(renamed);
        cy.get(commonSelectors.buttonSelector("Save changes")).click();
        confirmMigration();
        cy.wait("@renameTable").its("response.statusCode").should("eq", 200);
        cy.get(tjdb.tableItem(renamed)).should("be.visible");
        apiAddColumn(renamed, plainColumn("after_rename")).its("status").should("eq", 201);
        tooljetDatabaseRequest("POST", `/table/${ws.t2.name}/column`, { column: plainColumn("extra") })
          .its("status")
          .should("eq", 403);
      });
    });
  });

  it("should let Edit on All tables change rows of every table, including a new one, but not delete a table", () => {
    setupWorkspace().then((ws) => {
      builderWithoutTjdbRights().then(({ email: builder, group }) => {
        grantTjdb(group.id, { tables: "all", level: "edit" });
        expectGroupSaved(group.id, { create: false, delete: false, rows: [{ tables: "all", level: "edit" }] });
        const later = { name: tjdbTableName("t3") };
        trackTable(later.name);
        apiCreateTable(later.name).then((id) => (later.id = id));
        apiSeedSql(ws.t1.id, "INSERT INTO {{self}} (name) VALUES ('second')", ws.envs.development)
          .its("status")
          .should("eq", 201);

        loginAs(builder);
        openDatabasePage();
        expectDatabasePage({ createEnabled: false, tables: [ws.t1.name, ws.t2.name, later.name] });
        cy.then(() =>
          tjdbProxyWriteWhenSchemaReady("POST", later.id, ws.envs.development, { body: { name: "new-table-row" } })
            .its("status")
            .should("eq", 201)
        );

        openTable(ws.t1.name);
        expectRowActions(true);
        [1, 2].forEach((rowId) =>
          cy.get(tjdb.rowOf(rowId)).closest("tr").find(tjdbPageSelectors.rowCheckbox).first().check({ force: true })
        );
        cy.intercept("DELETE", "**/api/tooljet-db/proxy/**").as("deleteRows");
        cy.get(tjdb.deleteRowsButton).click();
        cy.get(tjdbPageSelectors.deleteRowsModal).contains("button", "Delete").click();
        cy.wait("@deleteRows").its("response.statusCode").should("be.oneOf", [200, 204]);
        cy.reload();
        cy.get(tjdb.tableItem(ws.t1.name)).click();
        cy.get(tjdb.noRecordsText).should("be.visible");
        expectTableDeleteLocked(ws.t1.name);
        tooljetDatabaseRequest("DELETE", `/table/${ws.t1.name}`).its("status").should("eq", 403);

        loginAs();
        apiSelectRows(ws.t1.id, ws.envs.development).then((rows) => expect(rows, "rows deleted").to.have.length(0));
        tooljetDatabaseRequest("GET", "/tables").then((response) =>
          expect(response.body.result.map((table) => table.table_name), "table kept").to.include(ws.t1.name)
        );
      });
    });
  });

  it("should add up Edit from two groups", () => {
    setupWorkspace().then((ws) => {
      builderWithoutTjdbRights().then(({ email: builder, group }) => {
        grantTjdb(group.id, { tables: [ws.t1.id], level: "edit" });
        createGroup([builder]).then((second) => {
          grantTjdb(second.id, { tables: [ws.t2.id], level: "edit" });
          expectGroupSaved(second.id, { rows: [{ tables: [ws.t2.id], level: "edit" }] });
        });
        expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "edit" }] });

        loginAs(builder);
        openDatabasePage();
        expectDatabasePage({ tables: [ws.t1.name, ws.t2.name] });
        tjdbProxy("POST", ws.t1.id, ws.envs.development, { body: { name: "a" } }).its("status").should("eq", 201);
        tjdbProxy("POST", ws.t2.id, ws.envs.development, { body: { name: "b" } }).its("status").should("eq", 201);
      });
    });
  });

  it("should offer only the Build with table in the editor, lock saved queries on other tables, and still run them in the released app", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([
        ["q_t1", ws.t1.id],
        [
          "q_join",
          ws.t1.id,
          {
            operation: "join_tables",
            join_table: {
              joins: [{ conditions: {}, joinType: "INNER", table: ws.t1.id }],
              from: { name: ws.t1.id, type: "Table" },
              fields: [],
            },
          },
        ],
        ["q_t2", ws.t2.id, listRowsOnPageLoad],
        ["q_joined", ws.t1.id, joinOn(ws.t1.id, ws.t2.id)],
      ]).then((app) => {
        inviteUser("end-user").then((endUser) => {
          letEndUsersViewApps();
          builderWithoutTjdbRights().then(({ email: builder, group }) => {
            grantTjdb(group.id, { tables: [ws.t1.id], level: "buildWith" });
            expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "buildWith" }] });

            loginAs(builder);
            openDatabasePage();
            expectDatabasePage({ hidden: [ws.t1.name, ws.t2.name], empty: true });
            openEditor(app);
            openQuery("q_t1");
            expectPicker([ws.t1.name], [ws.t2.name]);
            previewQuery().then((response) => {
              expectRun(response, ws.t1.name, "ok");
              expect(response.body.data.map((row) => row.name)).to.deep.eq(["one"]);
            });
            cy.get(tjdbQuerySelectors.previewContent).should("contain.text", "one");
            openQuery("q_join");
            // the join picker leaves out the base table, so only t2 could appear here
            expectPicker([], [ws.t2.name], { joining: true });
            openQuery("q_t2");
            expectQueryLocked(true, { previewEnabled: false });
            // one joined table without Build with locks the whole saved join
            openQuery("q_joined");
            expectQueryLocked(true, { previewEnabled: false });

            loginAs();
            cy.then(() => {
              apiPublishVersion(app, "v1");
              apiPromoteAppVersion(app, ws.envs.development);
            });
            cy.then(() => apiRunTableQuery(app, app.queryIds.q_t2, ws.envs.production)).then((response) =>
              expectRun(response, ws.t2.name, "notRestricted")
            );
            loginAs(endUser);
            // Build with is an editor rule only: the end user's run is never refused for it
            cy.then(() => apiRunTableQuery(app, app.queryIds.q_t2, ws.envs.production)).then((response) =>
              expectRun(response, ws.t2.name, "notRestricted")
            );
          });
        });
      });
    });
  });

  it("should offer only Build with tables for a relation and show a just-created table in the query editor", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([["q_new", ws.t1.id]]).then((app) => {
        builderWithoutTjdbRights().then(({ email: builder, group }) => {
          setMasters(group.name, { create: true, delete: false });
          grantTjdb(group.id, { tables: [ws.t1.id], level: "buildWith" });
          expectGroupSaved(group.id, { create: true, delete: false, rows: [{ tables: [ws.t1.id], level: "buildWith" }] });
          const child = tjdbTableName("fk");
          const fresh = tjdbTableName("fresh");
          trackTable(child);
          trackTable(fresh);

          loginAs(builder);
          tooljetDatabaseRequest("POST", "/table", tableWithForeignKey(child, ws.t2)).its("status").should("eq", 403);
          openDatabasePage();
          cy.get(tjdb.addTableButton).click();
          cy.get(tjdb.tableNameInput).type(tjdbTableName("ui"));
          cy.contains("Add relation").click();
          cy.get(tjdbQuerySelectors.popoverButton).eq(2).click();
          cy.get(tjdbQuerySelectors.popover).should("contain.text", ws.t1.name).and("not.contain.text", ws.t2.name);

          loginAs();
          grantTjdb(group.id, { tables: [ws.t2.id], level: "buildWith" });
          loginAs(builder);
          tooljetDatabaseRequest("POST", "/table", tableWithForeignKey(child, ws.t2)).its("status").should("eq", 201);

          // "Add new table" moves to the Database page inside the app shell, no full page load
          openEditor(app);
          openQuery("q_new");
          cy.get(tjdbQuerySelectors.tablePicker).click();
          cy.contains("Add new table").click();
          cy.get(tjdb.addTableButton).click();
          cy.get(tjdb.tableNameInput).clear().type(fresh);
          cy.get(commonSelectors.buttonSelector("Create")).click();
          cy.get(tjdb.tableItem(fresh), { timeout: 20000 }).should("be.visible");
          cy.go("back");
          cy.get(tjdbQuerySelectors.queriesButton, { timeout: 30000 }).should("be.visible");
          openQueriesPanel();
          cy.get(tjdbQuerySelectors.queryListItem("q_new"), { timeout: 30000 }).click();
          cy.get(tjdbQuerySelectors.tablePicker).click();
          cy.get(tjdbQuerySelectors.popover).should("contain.text", fresh);
        });
      });
    });
  });

  it("should show the Restrict message to a builder in the editor and refuse every run on the restricted table", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([
        ["q_t1", ws.t1.id],
        ["q_t2", ws.t2.id],
        ["q_join", ws.t2.id, joinOn(ws.t2.id, ws.t1.id)],
        ["q_sql", ws.t2.id, { operation: "sql_execution", sql_execution: { sqlQuery: `SELECT * FROM "${ws.t1.name}"` } }],
        [
          "q_bulk",
          ws.t1.id,
          {
            operation: "bulk_update_with_primary_key",
            bulk_update_with_primary_key: { primary_key: ["id"], rows_update: [{ id: 1, name: "bulk-updated" }] },
          },
        ],
      ]).then((app) => {
        createAppWithQueries([["m_t1", ws.t1.id]], "module").then((module) => {
          builderWithoutTjdbRights().then(({ email: builder, group }) => {
            grantTjdb(group.id, { tables: "all", level: "buildWith" });
            grantTjdb(group.id, { tables: [ws.t1.id], level: "none", restrict: true });
            expectGroupSaved(group.id, {
              rows: [
                { tables: "all", level: "buildWith" },
                { tables: [ws.t1.id], level: "none", restrict: true },
              ],
            });

            loginAs(builder);
            openEditor(app);
            openQuery("q_t1");
            previewQuery().then((response) => expectRun(response, ws.t1.name, "restricted"));
            cy.contains(tjdbPermissionMessages.restricted(ws.t1.name)).should("be.visible");
            openQuery("q_t2");
            previewQuery().then((response) => expectRun(response, ws.t2.name, "ok"));

            ["q_join", "q_sql", "q_bulk"].forEach((name) =>
              apiRunTableQuery(app, app.queryIds[name], ws.envs.development).then((response) =>
                expectRun(response, ws.t1.name, "restricted")
              )
            );
            apiRunTableQuery(module, module.queryIds.m_t1, ws.envs.development).then((response) =>
              expectRun(response, ws.t1.name, "restricted")
            );

            // a run started from the editor checks the signed-in caller
            buildTjdbListWorkflow(ws.t1.id).then((workflow) => {
              runWorkflowFromEditor(workflow).then((result) => {
                expect(result.executionStatus, "editor run status").not.to.eq("completed");
                cy.apiGetWorkflowExecution(result.executionId).then((execution) =>
                  expectWorkflowRun(execution, ws.t1.name, "restricted")
                );
              });
            });

            loginAs();
            apiSelectRows(ws.t1.id, ws.envs.development).then((rows) =>
              expect(rows.map((row) => row.name), "restricted table unchanged").to.deep.eq(["one"])
            );
          });
        });
      });
    });
  });

  it("should show the Restrict message to an end user in the released app and refuse the module and workflow runs", () => {
    setupWorkspace().then((ws) => {
      inviteUser("end-user").then((endUser) => {
        letEndUsersViewApps();
        buildTjdbListWorkflow(ws.t1.id).then((workflow) => {
          releaseApp(workflow, ws, [ws.t1]);
          createAppWithQueries([
            ["q_r1", ws.t1.id, listRowsOnPageLoad],
            ["q_r2", ws.t2.id, listRowsOnPageLoad],
          ]).then((app) => {
            addWorkflowQuery(app, workflow.id).then((workflowQueryId) => {
              releaseApp(app, ws, [ws.t2]);
              createAppWithQueries([["m_t1", ws.t1.id]], "module").then((module) => {
                cy.apiGetGroupId("end-user").then((endUserGroupId) => {
                  grantTjdb(endUserGroupId, { tables: [ws.t1.id], level: "none", restrict: true });
                  expectGroupSaved(endUserGroupId, { rows: [{ tables: [ws.t1.id], level: "none", restrict: true }] });
                });

                loginAs(endUser);
                cy.intercept("POST", queryRunRoute).as("run");
                cy.intercept("POST", "**/api/workflow_executions/*/trigger").as("appWorkflowRun");
                openReleasedApp(app);
                cy.wait(["@run", "@run"]).then((calls) => {
                  const bodies = calls.map((call) => call.response.body || {});
                  expect(bodies.some((body) => isRunRestricted(body, ws.t1.name)), "the restricted table's query is refused").to.eq(true);
                  expect(bodies.some((body) => body.status === "ok"), "the other table's query runs").to.eq(true);
                });
                cy.contains(tjdbPermissionMessages.restricted(ws.t1.name)).should("be.visible");
                cy.wait("@appWorkflowRun", { responseTimeout: 60000 }).then((call) => {
                  expect(call.request.body.queryId, "the app's saved workflow query").to.eq(workflowQueryId);
                  expect(call.response.body.result.executionStatus, "the caller's Restrict blocks the app run").to.eq("failed");
                  loginAs();
                  cy.apiGetWorkflowExecution(call.response.body.result.executionId).then((execution) =>
                    expectWorkflowRun(execution, ws.t1.name, "restricted")
                  );
                });

                loginAs(endUser);
                apiRunTableQuery(module, module.queryIds.m_t1, ws.envs.development).then((response) =>
                  expectRun(response, ws.t1.name, "restricted")
                );

                // a public app run has no signed-in user to restrict
                loginAs();
                cy.apiMakeAppPublic(app.id);
                cy.clearCookies();
                cy.request({
                  method: "POST",
                  url: `${Cypress.env("server_host")}/api/data-queries/${app.queryIds.q_r1}/versions/${app.versionId}/run/${ws.envs.development}`,
                  failOnStatusCode: false,
                  body: {},
                }).then((response) => expectRun(response, ws.t1.name, "notRestricted"));
              });
            });
          });
        });
      });
    });
  });

  it("should let Restrict win over Edit on All tables for query runs while rows stay editable", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([["q_t1", ws.t1.id]]).then((app) => {
        builderWithoutTjdbRights().then(({ email: builder, group }) => {
          grantTjdb(group.id, { tables: "all", level: "edit" });
          grantTjdb(group.id, { tables: [ws.t1.id], level: "none", restrict: true });
          expectGroupSaved(group.id, {
            rows: [
              { tables: "all", level: "edit" },
              { tables: [ws.t1.id], level: "none", restrict: true },
            ],
          });

          loginAs(builder);
          apiRunTableQuery(app, app.queryIds.q_t1, ws.envs.development).then((response) =>
            expectRun(response, ws.t1.name, "restricted")
          );
          openEditor(app);
          openQuery("q_t1");
          previewQuery().then((response) => expectRun(response, ws.t1.name, "restricted"));
          cy.contains(tjdbPermissionMessages.restricted(ws.t1.name)).should("be.visible");

          // Restrict is about query runs: the Database page still reads and edits the table
          tjdbProxy("GET", ws.t1.id, ws.envs.development).its("status").should("eq", 200);
          openDatabasePage();
          openTable(ws.t1.name);
          cy.get(tjdb.columnCells("name")).should("contain.text", "one");
          addRowFromUi("edit-ok");
          tjdbProxy("POST", ws.t1.id, ws.envs.development, { body: { name: "edit-ok-api" } })
            .its("status")
            .should("eq", 201);
        });
      });
    });
  });

  it("should never restrict an admin who is in the restricting group", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([["q_t1", ws.t1.id]]).then((app) => {
        createGroup([adminEmail]).then((group) => {
          grantTjdb(group.id, { tables: [ws.t1.id], level: "none", restrict: true });
          expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "none", restrict: true }] });
        });

        apiRunTableQuery(app, app.queryIds.q_t1, ws.envs.development).then((response) => {
          expectRun(response, ws.t1.name, "ok");
          expect(response.body.data.map((row) => row.name)).to.deep.eq(["one"]);
        });
        openEditor(app);
        openQuery("q_t1");
        previewQuery().then((response) => expectRun(response, ws.t1.name, "ok"));
        cy.get(tjdbQuerySelectors.previewContent).should("contain.text", "one");
      });
    });
  });

  it("should run a webhook as the workflow owner: refused when the owner is restricted, run when only another user is", () => {
    setupWorkspace().then((ws) => {
      inviteUser("builder").then((owner) => {
        inviteUser("builder").then((other) => {
          createGroup([owner]).then((group) => {
            grantTjdb(group.id, { tables: [ws.t1.id], level: "none", restrict: true });
            expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "none", restrict: true }] });
          });
          const restrictedMessage = tjdbPermissionMessages.restricted(ws.t1.name);

          loginAs(owner);
          buildTjdbListWorkflow(ws.t1.id).then((ownersWorkflow) => {
            triggerWebhook(ownersWorkflow, owner).then((response) => {
              expect(response.status, tjdbBodyText(response.body).slice(0, 300)).to.eq(422);
              expect(response.body.error?.data?.type, "refusal type").to.eq("tj-403");
              expect(tjdbBodyText(response.body)).to.include(restrictedMessage);
            });
            triggerWebhook(ownersWorkflow, owner, { async: true }).then((response) => {
              expect(response.status, tjdbBodyText(response.body).slice(0, 300)).to.be.oneOf([200, 201, 202]);
              const executionId = response.body.workflow_execution_id;
              expect(executionId, "async start answers with a run id").to.exist;
              // a queued run already reads status "success"; only `executed` marks the end
              pollTjdb(() => cy.apiGetWorkflowExecution(executionId), (execution) => execution.executed, "the async webhook run").then(
                (execution) => expectWorkflowRun(execution, ws.t1.name, "restricted")
              );
            });
          });

          loginAs(other);
          buildTjdbListWorkflow(ws.t1.id).then((othersWorkflow) =>
            triggerWebhook(othersWorkflow, other).then((response) => {
              expect(response.status, tjdbBodyText(response.body).slice(0, 300)).to.be.oneOf([200, 201]);
              expect(tjdbBodyText(response.body)).to.include("one").and.not.include(restrictedMessage);
            })
          );
        });
      });
    });
  });

  it("should let a builder without ToolJet Database rights export an app with its table", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([["q_export", ws.t1.id]]).then((app) => {
        inviteUser("builder").then((builder) => {
          turnOffBuilderDefaults();

          loginAs(builder);
          cy.intercept("POST", "**/api/v2/resources/export").as("export");
          cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}`);
          selectAppCardOption(app.name, commonSelectors.appCardOptions(commonText.exportAppOption));
          cy.get(tjdbExportSelectors.modalCheckbox).parent().contains("Export ToolJet table schema").should("be.visible");
          cy.get(commonSelectors.buttonSelector(exportAppModalText.exportAll)).click();
          cy.wait("@export").then((call) => {
            expect(call.response.statusCode, "export from the UI").to.eq(201);
            expect(JSON.stringify(call.request.body)).to.include(ws.t1.id);
            const exportedTables = (call.response.body.tooljet_database || []).map((table) => table.table_name);
            expect(exportedTables).to.include(ws.t1.name);
          });

          // the import of that export gives the builder no rights on the imported table
          tjdbPermissionRequest("POST", "/v2/resources/export", {
            app: [{ id: app.id, search_params: { version_id: app.versionId } }],
            tooljet_database: [{ table_id: ws.t1.id }],
            organization_id: Cypress.env("workspaceId"),
          }).then((exported) => {
            expect(exported.status).to.eq(201);
            const imported = {
              ...exported.body,
              organization_id: Cypress.env("workspaceId"),
              app: exported.body.app.map((item) => ({ ...item, appName: `${app.name}-copy` })),
            };
            // an import reuses a table of the same name, so the original app and table go first
            loginAs();
            apiDeleteResource(app.id);
            tooljetDatabaseRequest("DELETE", `/table/${ws.t1.name}`).its("status").should("eq", 200);
            loginAs(builder);
            tjdbPermissionRequest("POST", "/v2/resources/import", imported).its("status").should("eq", 201);
            dbQuery(
              `SELECT table_name, created_by FROM internal_tables WHERE table_name = '${ws.t1.name}' AND id <> '${ws.t1.id}'`
            ).then((result) => {
              const copy = (result.rows || result)[0];
              expect(copy, "imported table").to.exist;
              expect(copy.created_by, "imported table has no creator").to.eq(null);
              tooljetDatabaseRequest("POST", `/table/${copy.table_name}/column`, { column: plainColumn("x") })
                .its("status")
                .should("eq", 403);
            });
          });
        });
      });
    });
  });
});

