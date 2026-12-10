import { commonSelectors } from "Selectors/common";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { apiAddUserToGroup } from "Support/utils/manageGroups";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  createTjdbGroup,
  deleteTjdbGranularRow,
  listGranularRows,
  loginToTjdbWorkspace,
  narrowBuilderTjdbRow,
  onboardTjdbUser,
  restoreBuilderTjdbRow,
  setupTjdbPermissionTables,
  tjdbEntityName,
  tjdbPermissionMessages,
  tjdbProxy,
  tjdbRowsOf,
  tjdbTableName,
  tjdbProxyWriteWhenSchemaReady,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiAddColumn,
  apiColumnNames,
  apiCreateTable,
  apiDropTables,
  apiPromote,
  apiRawSqlMigration,
  apiRepairBaseline,
  apiSeedSql,
  apiSelectRows,
  apiWaitForTableInProxy,
  dbQuery,
  plainColumn,
  primaryKeyColumn,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

describe("ToolJet Database — Create, Delete and per-table Edit", () => {
  let ctx;
  let builder;
  let group;
  let tables;

  const openDatabasePage = () => {
    cy.intercept("GET", "**/api/tooljet-db/organizations/*/tables*").as("tables");
    cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}/database`);
    cy.wait("@tables");
  };

  const createTableFromUi = (name) => {
    cy.intercept("POST", "**/api/tooljet-db/organizations/*/table").as("createTable");
    cy.get(tjdb.addTableButton).should("be.enabled").click();
    cy.get(tjdb.tableNameInput).type(name);
    cy.get(tjdb.createButton).click();
    return cy.wait("@createTable").then((call) => {
      expect(call.response.statusCode, "create table from the UI").to.eq(201);
      return call.response.body.result.id;
    });
  };

  beforeEach(() => {
    setupTjdbPermissionTables().then((setup) => {
      ctx = setup;
      tables = [setup.t1.name, setup.t2.name];
    });
    cy.skipWalkthrough();
    onboardTjdbUser("builder").then((email) => (builder = email));
    narrowBuilderTjdbRow();
    cy.apiUpdateGroupPermission("builder", { tjdbCreate: false, tjdbDelete: false });
    cy.then(() => createTjdbGroup([builder])).then((created) => (group = created));
  });

  afterEach(() => {
    restoreBuilderTjdbRow();
    cy.then(() => Cypress.env("tjdbPermissionWorkspace") && cy.apiUpdateGroupPermission("builder", { tjdbCreate: true, tjdbDelete: true }));
    cy.then(() => apiDropTables(tables || []));
    archiveTjdbPermissionWorkspace();
  });

  it("should let a Create-only builder create a table but not delete one", () => {
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: true, tjdbDelete: false });
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    const created = tjdbTableName("own");
    tables.push(created);
    createTableFromUi(created);
    cy.get(tjdb.tableItem(created)).should("be.visible").trigger("mouseover");
    cy.get(tjdb.tableItem(created)).find(tjdb.tableKebabIcon).click();
    cy.get(tjdb.deleteTableOption).should("have.class", "tj-text-muted").click({ force: true });
    cy.get(tjdb.deleteTableModal).should("not.exist");
    tooljetDatabaseRequest("DELETE", `/table/${created}`).its("status").should("eq", 403);
    loginToTjdbWorkspace();
    tooljetDatabaseRequest("DELETE", `/table/${created}`).its("status").should("eq", 200);
  });

  it("should disable Create for a Delete-only builder and let them delete a table", () => {
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: false, tjdbDelete: true });
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    cy.get(tjdb.addTableButton).should("be.disabled");
    tooljetDatabaseRequest("POST", "/table", {
      table_name: tjdbTableName("nope"),
      columns: [primaryKeyColumn],
      foreign_keys: [],
    })
      .its("status")
      .should("eq", 403);
    tooljetDatabaseRequest("DELETE", `/table/${ctx.t2.name}`).its("status").should("eq", 200);
    loginToTjdbWorkspace();
    tooljetDatabaseRequest("GET", "/tables").then((response) => {
      expect(response.body.result.map((table) => table.table_name)).not.to.include(ctx.t2.name);
    });
  });

  it("should list only the editable table and let the builder add a row to it", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("be.visible");
    cy.get(tjdb.tableItem(ctx.t2.name)).should("not.exist");
    cy.get(tjdb.tableItem(ctx.t1.name)).click();
    cy.intercept("POST", "**/api/tooljet-db/proxy/**").as("addRow");
    cy.get(tjdb.addNewDataButton).first().click();
    cy.get(tjdb.addNewRowOption).click();
    cy.get(tjdb.rowInput("name")).type("by-builder");
    cy.get(commonSelectors.buttonSelector("Create")).click();
    cy.wait("@addRow").its("response.statusCode").should("eq", 201);
    cy.reload();
    cy.get(tjdb.tableItem(ctx.t1.name)).click();
    cy.get(tjdb.columnCells("name")).should("contain.text", "by-builder");
  });

  it("should let the builder add a column and rename only the editable table", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    apiAddColumn(ctx.t1.name, plainColumn("extra"));
    apiColumnNames(ctx.t1.name, ctx.envs.development).should("include", "extra");
    tooljetDatabaseRequest("POST", `/table/${ctx.t2.name}/column`, { column: plainColumn("extra") })
      .its("status")
      .should("eq", 403);
    tooljetDatabaseRequest("DELETE", `/table/${ctx.t2.name}/column/name`).its("status").should("eq", 403);
    // the grant is keyed by table id, so it survives a rename
    const renamed = tjdbTableName("t1r");
    const unchanged = (column_name, data_type, primaryKey = false) => {
      const column = {
        column_name,
        data_type,
        constraints_type: { is_not_null: primaryKey, is_primary_key: primaryKey, is_unique: false },
      };
      return { old_column: column, new_column: column };
    };
    tooljetDatabaseRequest("PATCH", `/table/${ctx.t1.name}`, {
      table_name: ctx.t1.name,
      new_table_name: renamed,
      columns: [
        unchanged("id", "serial", true),
        unchanged("name", "character varying"),
        unchanged("extra", "character varying"),
      ],
    })
      .its("status")
      .should("eq", 200);
    cy.then(() => (tables[0] = renamed));
    apiAddColumn(renamed, plainColumn("after_rename"));
    loginToTjdbWorkspace();
    apiColumnNames(ctx.t2.name, ctx.envs.development).should("not.include", "extra");
  });

  it("should promote the editable table and refuse promote of the other", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    apiPromote(ctx.t2.id, ctx.envs.development).its("status").should("eq", 403);
    apiPromote(ctx.t1.id, ctx.envs.development).then((response) => {
      expect(response.status).to.eq(201);
      expect(response.body.result.promoted_to).to.eq("staging");
    });
  });

  it("should show the empty state without Edit and lock row actions when Delete shows every table", () => {
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("not.exist");
    cy.get(tjdb.noRecordsText).should("contain.text", "You don't have any tables yet.");
    loginToTjdbWorkspace();
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: false, tjdbDelete: true });
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("be.visible");
    cy.get(tjdb.tableItem(ctx.t2.name)).should("be.visible").click();
    cy.get(tjdb.columnCells("name")).should("contain.text", "seed");
    cy.get(tjdb.addNewDataButton).first().should("be.disabled");
    cy.get(tjdb.searchIcon).click();
    cy.get(tjdb.searchInput).type(ctx.t1.name);
    cy.get(tjdb.tableItem(ctx.t1.name)).should("be.visible");
    cy.get(tjdb.tableItem(ctx.t2.name)).should("not.exist");
    // CSV export reads through the proxy, which stays open without Edit
    tjdbProxy("GET", ctx.t2.id, ctx.envs.development).its("status").should("eq", 200);
  });

  it("should refuse proxy row changes on a table without Edit and still serve reads", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    tjdbProxy("GET", ctx.t2.id, ctx.envs.development).its("status").should("eq", 200);
    [
      ["POST", { body: { name: "x" } }],
      ["PATCH", { query: "name=eq.seed", body: { name: "y" } }],
      ["DELETE", { query: "name=eq.seed" }],
    ].forEach(([method, options]) => {
      tjdbProxy(method, ctx.t2.id, ctx.envs.development, options).then((response) => {
        expect(response.status, method).to.eq(403);
        expect(JSON.stringify(response.body), method).to.include(tjdbPermissionMessages.noAccess);
      });
    });
    loginToTjdbWorkspace();
    apiSelectRows(ctx.t2.id, ctx.envs.development).then((rows) => {
      expect(rows.map((row) => row.name)).to.deep.eq(["seed"]);
    });
  });

  it("should refuse a row change on another table sent through the editable table", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    tjdbProxy("DELETE", `${ctx.t1.id}/../${ctx.t2.id}`, ctx.envs.development, { query: "name=eq.seed" })
      .its("status")
      .should("be.oneOf", [400, 403, 404]);
    tjdbProxy("POST", ctx.t1.id, ctx.envs.development, {
      query: `select=*,${encodeURIComponent(ctx.t2.id)}(*)`,
      body: { name: "x" },
    });
    loginToTjdbWorkspace();
    apiSelectRows(ctx.t2.id, ctx.envs.development).then((rows) => {
      expect(rows.map((row) => row.name), "the other table is unchanged").to.deep.eq(["seed"]);
    });
  });

  it("should disable bulk upload and seed data without Edit and refuse both routes", () => {
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: false, tjdbDelete: true });
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    cy.get(tjdb.tableItem(ctx.t2.name)).click();
    cy.get(tjdb.addNewDataButton).first().should("be.disabled");
    apiSeedSql(ctx.t2.id, "INSERT INTO {{self}} (name) VALUES ('x')", ctx.envs.development)
      .its("status")
      .should("eq", 403);
    cy.getAuthHeaders().then((headers) => {
      const form = new FormData();
      form.append("file", new Blob(["name\nx\n"], { type: "text/csv" }), "rows.csv");
      cy.request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/tooljet-db/organizations/${Cypress.env("workspaceId")}/table/${ctx.t2.name}/bulk-upload?environment_id=${ctx.envs.development}`,
        headers,
        body: form,
        failOnStatusCode: false,
      })
        .its("status")
        .should("eq", 403);
    });
    loginToTjdbWorkspace();
    apiSelectRows(ctx.t2.id, ctx.envs.development).then((rows) => expect(rows).to.have.length(1));
  });

  it("should refuse raw SQL migration and baseline repair on a table without Edit", () => {
    loginToTjdbWorkspace(builder);
    apiRawSqlMigration(ctx.t2.id, 'ALTER TABLE "{{self}}" ADD COLUMN x integer').its("status").should("eq", 403);
    apiRepairBaseline(ctx.t2.id).its("status").should("eq", 403);
    loginToTjdbWorkspace();
    apiColumnNames(ctx.t2.name, ctx.envs.development).should("not.include", "x");
  });

  it("should let a creator edit their own table but not delete it without Delete", () => {
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: true, tjdbDelete: false });
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    const own = tjdbTableName("own");
    tables.push(own);
    createTableFromUi(own).then((ownId) => {
      cy.get(tjdb.tableItem(own)).should("be.visible");
      apiWaitForTableInProxy(ownId, ctx.envs.development);
      apiAddColumn(own, plainColumn("code"));
      tjdbProxyWriteWhenSchemaReady("POST", ownId, ctx.envs.development, { body: { code: "mine" } }).then((response) => {
        expect(response.status, JSON.stringify(response.body).slice(0, 300)).to.eq(201);
      });
      tooljetDatabaseRequest("DELETE", `/table/${own}`).its("status").should("eq", 403);
    });
  });

  it("should drop creator edit on demotion and give it back on promotion", () => {
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: true, tjdbDelete: false });
    let control;
    onboardTjdbUser("builder").then((email) => (control = email));
    cy.then(() => apiAddUserToGroup(group.id, control));
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    const own = tjdbTableName("dem");
    tables.push(own);
    apiCreateTable(own).then((ownId) => {
      tjdbProxyWriteWhenSchemaReady("POST", ownId, ctx.envs.development, { body: { name: "creator" } })
        .its("status")
        .should("eq", 201);
      loginToTjdbWorkspace();
      cy.apiUpdateUserRole(builder, "end-user");
      loginToTjdbWorkspace(builder);
      tjdbProxy("POST", ownId, ctx.envs.development, { body: { name: "demoted" } }).its("status").should("eq", 403);
      loginToTjdbWorkspace();
      cy.apiUpdateUserRole(builder, "builder");
      loginToTjdbWorkspace(builder);
      tjdbProxy("POST", ownId, ctx.envs.development, { body: { name: "promoted" } }).its("status").should("eq", 201);
      // control: an untouched builder in the same group keeps Edit on T1 throughout
      cy.then(() => loginToTjdbWorkspace(control));
      tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "control" } }).its("status").should("eq", 201);
    });
  });

  it("should add up Edit from two groups", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    createTjdbGroup([builder]).then((secondGroup) => {
      addTjdbGranularRow(secondGroup.id, { canEdit: true, tableIds: [ctx.t2.id] }).its("status").should("eq", 201);
    });
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("be.visible");
    cy.get(tjdb.tableItem(ctx.t2.name)).should("be.visible");
    tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "a" } }).its("status").should("eq", 201);
    tjdbProxy("POST", ctx.t2.id, ctx.envs.development, { body: { name: "b" } }).its("status").should("eq", 201);
  });

  it("should keep an end user refused even with a hand-written Edit row", () => {
    const rowName = tjdbEntityName("handmade");
    onboardTjdbUser("end-user").then((endUser) => {
      cy.apiGetGroupId("end-user").then((endUserGroupId) => {
        addTjdbGranularRow(endUserGroupId, { canEdit: true, isAll: true }).its("status").should("eq", 400);
        // written past the API on purpose: the server must still refuse the end user
        dbQuery(
          `WITH gp AS (INSERT INTO granular_permissions (name, type, group_id, is_all) VALUES ('${rowName}', 'tooljet_db_table', '${endUserGroupId}', true) RETURNING id)
           INSERT INTO tooljet_db_tables_group_permissions (granular_permission_id, can_edit, can_use, can_run_query) SELECT id, true, true, true FROM gp`
        );
      });
      loginToTjdbWorkspace(endUser);
      tooljetDatabaseRequest("POST", `/table/${ctx.t1.name}/column`, { column: plainColumn("x") })
        .its("status")
        .should("eq", 403);
      tooljetDatabaseRequest("DELETE", `/table/${ctx.t1.name}/column/name`).its("status").should("eq", 403);
      tooljetDatabaseRequest("POST", `/table/${ctx.t1.name}/foreignkey`, { foreign_keys: [] })
        .its("status")
        .should("eq", 403);
      tooljetDatabaseRequest("DELETE", `/table/${ctx.t1.name}`).its("status").should("eq", 403);
      tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "x" } }).its("status").should("eq", 403);
      loginToTjdbWorkspace();
      apiSelectRows(ctx.t1.id, ctx.envs.development).then((rows) => expect(rows).to.have.length(1));
      dbQuery(`DELETE FROM granular_permissions WHERE name = '${rowName}'`);
    });
  });

  it("should refuse a row add after an admin removes Edit and hide the table after reload", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    openDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).click();
    loginToTjdbWorkspace();
    listGranularRows(group.id).then((granular) =>
      deleteTjdbGranularRow(tjdbRowsOf(granular)[0].id).its("status").should("eq", 200)
    );
    loginToTjdbWorkspace(builder);
    cy.intercept("POST", "**/api/tooljet-db/proxy/**").as("addRow");
    cy.get(tjdb.addNewDataButton).first().click();
    cy.get(tjdb.addNewRowOption).click();
    cy.get(tjdb.rowInput("name")).type("late");
    cy.get(commonSelectors.buttonSelector("Create")).click();
    cy.wait("@addRow").its("response.statusCode").should("eq", 403);
    cy.contains(tjdbPermissionMessages.noAccess).should("be.visible");
    cy.reload();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("not.exist");
  });
});
