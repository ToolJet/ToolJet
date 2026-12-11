import { commonSelectors } from "Selectors/common";
import { tjdbPageSelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { apiAddUserToGroup } from "Support/utils/manageGroups";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  createTjdbGroup,
  deleteTjdbGranularRow,
  expectNoTjdbDatabasePage,
  listGranularRows,
  loginToTjdbWorkspace,
  narrowBuilderTjdbRow,
  onboardTjdbUser,
  openTjdbDatabasePage,
  restoreBuilderTjdbRow,
  setupTjdbPermissionTables,
  tjdbEntityName,
  tjdbPermissionMessages,
  tjdbPermissionRequest,
  tjdbProxy,
  tjdbProxyWriteWhenSchemaReady,
  tjdbRowsOf,
  tjdbTableName,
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
  plainColumn,
  primaryKeyColumn,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

describe("ToolJet Database — Create, Delete and per-table Edit", () => {
  let ctx;
  let builder;
  let group;
  let tables;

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

  const openTable = (name) => {
    cy.get(tjdb.tableItem(name)).scrollIntoView().click();
    cy.get(tjdb.columnHeader("id")).should("be.visible");
  };

  const openTableMenu = (name, optionSelector) => {
    openTable(name);
    // the kebab is only rendered while the pointer is over the list item
    cy.get(tjdb.tableItem(name)).trigger("mouseover");
    cy.get(tjdb.tableItem(name)).find(tjdb.tableKebabIcon).click();
    return cy.get(optionSelector);
  };

  // every schema change from the Database page asks for a migration confirmation
  const confirmMigration = () => {
    cy.get(tjdb.migrationModal).should("be.visible");
    cy.get(tjdb.migrationRun).click();
    cy.get(tjdb.migrationModal).should("not.exist");
  };

  const addRowFromUi = (value) => {
    cy.get(tjdb.addNewDataButton).first().click();
    cy.get(tjdb.addNewRowOption).click();
    cy.get(tjdb.rowInput("name")).type(value);
    cy.get(commonSelectors.buttonSelector("Create")).click();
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

  it("should let a Create-only builder create a table, edit it as its creator, and not delete it", () => {
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: true, tjdbDelete: false });
    loginToTjdbWorkspace(builder);
    openTjdbDatabasePage();
    const own = tjdbTableName("own");
    tables.push(own);
    createTableFromUi(own).then((ownId) => {
      cy.get(tjdb.tableItem(own)).should("be.visible");
      apiWaitForTableInProxy(ownId, ctx.envs.development);
      apiAddColumn(own, plainColumn("code"));
      tjdbProxyWriteWhenSchemaReady("POST", ownId, ctx.envs.development, { body: { code: "mine" } }).then((response) => {
        expect(response.status, JSON.stringify(response.body).slice(0, 300)).to.eq(201);
      });
    });
    openTableMenu(own, tjdb.deleteTableOption).should("have.class", "tj-text-muted").click({ force: true });
    cy.get(tjdb.deleteTableModal).should("not.exist");
    tooljetDatabaseRequest("DELETE", `/table/${own}`).its("status").should("eq", 403);
    loginToTjdbWorkspace();
    tooljetDatabaseRequest("DELETE", `/table/${own}`).its("status").should("eq", 200);
  });

  it("should disable Create for a Delete-only builder and let them delete a table", () => {
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: false, tjdbDelete: true });
    loginToTjdbWorkspace(builder);
    openTjdbDatabasePage();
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
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id], name: tjdbEntityName("edit") })
      .its("status")
      .should("eq", 201);
    addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t2.id], name: tjdbEntityName("use") })
      .its("status")
      .should("eq", 201);
    loginToTjdbWorkspace(builder);
    // the Database page list is built from the session payload
    tjdbPermissionRequest("GET", "/authorize").then((response) => {
      expect(response.status).to.eq(200);
      const permissions = response.body.tooljet_db_group_permissions;
      expect(permissions).to.have.all.keys("editable_tables_id", "is_all_editable", "usable_tables_id", "is_all_usable");
      expect(permissions.is_all_editable).to.eq(false);
      expect(permissions.editable_tables_id).to.deep.eq([ctx.t1.id]);
      expect(permissions.usable_tables_id).to.include(ctx.t2.id);
    });
    openTjdbDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("be.visible");
    cy.get(tjdb.tableItem(ctx.t2.name)).should("not.exist");
    openTable(ctx.t1.name);
    cy.intercept("POST", "**/api/tooljet-db/proxy/**").as("addRow");
    addRowFromUi("by-builder");
    cy.wait("@addRow").its("response.statusCode").should("eq", 201);
    cy.reload();
    cy.get(tjdb.tableItem(ctx.t1.name)).click();
    cy.get(tjdb.columnCells("name")).should("contain.text", "by-builder");
  });

  it("should let the builder add a column and rename only the editable table", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    openTjdbDatabasePage();
    cy.get(tjdb.tableItem(ctx.t2.name)).should("not.exist");
    openTable(ctx.t1.name);
    cy.intercept("POST", "**/api/tooljet-db/organizations/*/table/*/column").as("addColumn");
    cy.get(tjdb.addColumnPlus).click();
    cy.get(tjdb.columnNameInput).type("extra");
    cy.get(tjdb.dataTypeDropdown).click();
    cy.contains(tjdb.dropdownOption, /^varchar/).click();
    cy.get(tjdb.createButton).click();
    confirmMigration();
    cy.wait("@addColumn").its("response.statusCode").should("eq", 201);
    cy.get(tjdb.columnHeader("extra")).should("exist");
    apiColumnNames(ctx.t1.name, ctx.envs.development).should("include", "extra");
    tooljetDatabaseRequest("POST", `/table/${ctx.t2.name}/column`, { column: plainColumn("extra") })
      .its("status")
      .should("eq", 403);
    tooljetDatabaseRequest("DELETE", `/table/${ctx.t2.name}/column/name`).its("status").should("eq", 403);

    // the grant is keyed by table id, so it survives a rename
    const renamed = tjdbTableName("t1r");
    cy.intercept("PATCH", "**/api/tooljet-db/organizations/*/table/*").as("renameTable");
    openTableMenu(ctx.t1.name, tjdb.renameTableOption).click();
    cy.get(tjdb.tableNameInput).should("have.value", ctx.t1.name);
    cy.get(tjdb.tableNameInput).clear().type(renamed);
    cy.get(commonSelectors.buttonSelector("Save changes")).click();
    confirmMigration();
    cy.wait("@renameTable").its("response.statusCode").should("eq", 200);
    cy.then(() => (tables[0] = renamed));
    cy.get(tjdb.tableItem(renamed)).should("be.visible");
    apiAddColumn(renamed, plainColumn("after_rename"));
    loginToTjdbWorkspace();
    apiColumnNames(ctx.t2.name, ctx.envs.development).should("not.include", "extra");
  });

  it("should promote the editable table and refuse promote of the other", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    apiPromote(ctx.t2.id, ctx.envs.development).its("status").should("eq", 403);
    openTjdbDatabasePage();
    openTable(ctx.t1.name);
    cy.get(tjdb.historyButton).click();
    cy.get(tjdb.drawer).should("be.visible");
    cy.intercept("POST", "**/api/tooljet-db/organizations/*/table/*/promote").as("promote");
    // the first click opens the promote preview, the second runs it
    cy.contains(tjdbPageSelectors.textButton, "Run in staging").click();
    cy.contains(tjdbPageSelectors.textButton, "Run in staging").click();
    cy.wait("@promote").then((call) => {
      expect(call.response.statusCode).to.eq(201);
      expect(call.response.body.result.promoted_to).to.eq("staging");
    });
  });

  it("should show the empty state without Edit, lock row actions when Delete shows every table, and refuse bulk upload and seed data", () => {
    loginToTjdbWorkspace(builder);
    openTjdbDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("not.exist");
    cy.get(tjdb.noRecordsText).should("contain.text", "You don't have any tables yet.");
    loginToTjdbWorkspace();
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: false, tjdbDelete: true });
    loginToTjdbWorkspace(builder);
    openTjdbDatabasePage();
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

  it("should refuse raw SQL migration and baseline repair on a table without Edit", () => {
    // Delete shows every table on the Database page without giving Edit
    cy.apiUpdateGroupPermission(group.name, { tjdbCreate: false, tjdbDelete: true });
    loginToTjdbWorkspace(builder);
    openTjdbDatabasePage();
    openTable(ctx.t2.name);
    cy.get(tjdb.historyButton).click();
    cy.get(tjdb.drawer).should("be.visible");
    cy.get(tjdb.drawerRow).should("have.length.at.least", 1);
    cy.get(tjdb.newMigrationButton).should("not.exist");
    cy.contains(tjdbPageSelectors.textButton, "Run in staging").should("not.exist");
    apiRawSqlMigration(ctx.t2.id, 'ALTER TABLE "{{self}}" ADD COLUMN x integer').its("status").should("eq", 403);
    apiRepairBaseline(ctx.t2.id).its("status").should("eq", 403);
    loginToTjdbWorkspace();
    apiColumnNames(ctx.t2.name, ctx.envs.development).should("not.include", "x");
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
      expectNoTjdbDatabasePage();
      tjdbProxy("POST", ownId, ctx.envs.development, { body: { name: "demoted" } }).its("status").should("eq", 403);
      loginToTjdbWorkspace();
      cy.apiUpdateUserRole(builder, "builder");
      loginToTjdbWorkspace(builder);
      openTjdbDatabasePage();
      cy.get(tjdb.tableItem(own)).should("be.visible");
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
    openTjdbDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("be.visible");
    cy.get(tjdb.tableItem(ctx.t2.name)).should("be.visible");
    tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "a" } }).its("status").should("eq", 201);
    tjdbProxy("POST", ctx.t2.id, ctx.envs.development, { body: { name: "b" } }).its("status").should("eq", 201);
  });

  it("should refuse a row add after an admin removes Edit and hide the table after reload", () => {
    addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    loginToTjdbWorkspace(builder);
    openTjdbDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).click();
    loginToTjdbWorkspace();
    listGranularRows(group.id).then((granular) =>
      deleteTjdbGranularRow(tjdbRowsOf(granular)[0].id).its("status").should("eq", 200)
    );
    loginToTjdbWorkspace(builder);
    cy.intercept("POST", "**/api/tooljet-db/proxy/**").as("addRow");
    addRowFromUi("late");
    cy.wait("@addRow").its("response.statusCode").should("eq", 403);
    cy.contains(tjdbPermissionMessages.noAccess).should("be.visible");
    cy.reload();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("not.exist");
  });

  it("should let an admin see every table, create one, add a row and delete a table on the Database page", () => {
    loginToTjdbWorkspace();
    openTjdbDatabasePage();
    cy.get(tjdb.tableItem(ctx.t1.name)).should("be.visible");
    cy.get(tjdb.tableItem(ctx.t2.name)).should("be.visible");
    const created = tjdbTableName("adm");
    tables.push(created);
    createTableFromUi(created);
    cy.get(tjdb.tableItem(created)).should("be.visible");
    openTable(ctx.t1.name);
    cy.intercept("POST", "**/api/tooljet-db/proxy/**").as("addRow");
    addRowFromUi("by-admin");
    cy.wait("@addRow").its("response.statusCode").should("eq", 201);
    cy.intercept("DELETE", "**/api/tooljet-db/organizations/*/table/*").as("deleteTable");
    openTableMenu(created, tjdb.deleteTableOption).click();
    cy.get(tjdb.deleteTableModal).should("be.visible");
    cy.get(tjdb.deleteTableConfirm).click();
    cy.wait("@deleteTable").its("response.statusCode").should("eq", 200);
    cy.get(tjdb.tableItem(created)).should("not.exist");
    apiSelectRows(ctx.t1.id, ctx.envs.development).then((rows) => {
      expect(rows.map((row) => row.name)).to.include("by-admin");
    });
    tooljetDatabaseRequest("GET", "/tables").then((response) => {
      expect(response.body.result.map((table) => table.table_name)).not.to.include(created);
    });
  });
});
