import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import {
  getEnvironmentIds,
  uniqueTableName,
  plainColumn,
  apiCreateTable,
  apiSeedSql,
  apiDropTables,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";
import { chooseTooljetDbTableAndOperation } from "Support/utils/tooljetDatabase/tooljetDatabaseQuery";
import { openQueryPanel } from "Support/utils/appBuilder/querymanager/queryPanel";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
} from "Support/utils/platform/customGroupGranularAccess";

// Each block runs only against a server started with its switch:
// tjdbBuilderEditDisabled -> TOOLJET_DB_DISABLE_BUILDER_EDIT=true, tjdbSqlModeDisabled -> TJDB_SQL_MODE_DISABLE=true.
const data = {};

const loginTo = (email) => {
  cy.apiLogout();
  cy.apiLogin(email, "password", Cypress.env("specWorkspaceId"));
};

const runQueryAndWait = () => {
  cy.intercept("POST", "/api/data-queries/*/versions/*/run/*").as("runQuery");
  cy.get(dataSourceSelector.queryCreateAndRunButton).click();
  return cy.wait("@runQuery").its("response.body");
};

const confirmMigration = () => {
  cy.get(tooljetDatabaseSelectors.migrationModal).should("be.visible");
  cy.get(tooljetDatabaseSelectors.migrationRun).click();
};

describe("ToolJet Database - builder schema edit switched off", () => {
  before(function () {
    if (!Cypress.env("tjdbBuilderEditDisabled")) this.skip();
  });

  beforeEach(() => {
    const stamp = Date.now();
    data.adminEmail = `tjdb-admin-${stamp}@example.com`;
    data.builderEmail = `tjdb-builder-${stamp}@example.com`;
    data.tableName = uniqueTableName("qa_switch");
    createSpecWorkspace("tjdb-switch");
    loginAsAdmin();
    cy.then(() => {
      const slug = Cypress.env("workspaceSlug");
      cy.apiFullUserOnboarding(fake.firstName, data.adminEmail, "admin", "password", slug);
      cy.apiLogin("dev@tooljet.io", "password", Cypress.env("specWorkspaceId"));
      cy.apiFullUserOnboarding(fake.firstName, data.builderEmail, "builder", "password", slug);
      cy.apiLogin("dev@tooljet.io", "password", Cypress.env("specWorkspaceId"));
    });
    getEnvironmentIds().then((envs) => {
      data.envs = envs;
    });
    apiCreateTable(data.tableName, [plainColumn("name")]).then((tableId) => {
      data.tableId = tableId;
    });
  });

  afterEach(() => {
    archiveSpecWorkspace();
  });

  it("should let an admin create and alter a table from the page, and a super admin by request [ATC-01]", () => {
    const adminTable = uniqueTableName("qa_switch_admin");
    loginTo(data.adminEmail);
    cy.intercept("POST", "**/api/tooljet-db/organizations/*/table").as("createTable");
    cy.intercept("POST", "**/api/tooljet-db/organizations/*/table/*/column").as("addColumn");
    cy.visit(`/${Cypress.env("workspaceSlug")}/database`);
    cy.get(tooljetDatabaseSelectors.addTableButton, { timeout: 20000 }).click();
    cy.get(tooljetDatabaseSelectors.tableNameInput).clear().type(adminTable);
    cy.get(commonSelectors.buttonSelector("Create")).click();
    cy.wait("@createTable").its("response.statusCode").should("eq", 201);

    cy.get(tooljetDatabaseSelectors.tableItem(adminTable)).click();
    cy.get(tooljetDatabaseSelectors.addColumnPlus).click();
    cy.get(tooljetDatabaseSelectors.columnNameInput).type("city");
    cy.get(tooljetDatabaseSelectors.dataTypeDropdown).click();
    cy.contains(tooljetDatabaseSelectors.dropdownOption, /^varchar/).click();
    cy.get(tooljetDatabaseSelectors.createButton).click();
    confirmMigration();
    cy.wait("@addColumn").its("response.statusCode").should("eq", 201);

    loginTo("dev@tooljet.io");
    tooljetDatabaseRequest("POST", `/table/${data.tableName}/column`, { column: plainColumn("by_super_admin") })
      .its("status")
      .should("eq", 201);
    tooljetDatabaseRequest("DELETE", `/table/${adminTable}`).its("status").should("eq", 200);
  });

  it("should still let a builder build and run a ToolJet DB query in an app [ATC-02]", () => {
    apiSeedSql(data.tableId, "INSERT INTO {{self}} (name) VALUES ('kept')", data.envs.development).its("status").should("eq", 201);
    loginTo(data.builderEmail);
    cy.apiCreateApp(`${fake.companyName}-tjdb-switch-${Date.now()}`);
    cy.apiAddQueryToApp({
      queryName: "switchQuery",
      options: { operation: "", transformationLanguage: "javascript", enableTransformation: false },
      dataSourceName: "tooljetdbdefault",
      dsKind: "tooljetdb",
    });
    cy.openApp();
    openQueryPanel();
    cy.get('[data-cy="list-query-switchquery"]').click();
    chooseTooljetDbTableAndOperation(data.tableName, "List rows");

    runQueryAndWait().then((body) => {
      expect(body.status).to.eq("ok");
      expect(body.data.map((row) => row.name)).to.include("kept");
    });
  });

  it("should hide the database page from a builder and refuse every schema request with 403 [ATC-03]", () => {
    loginTo(data.builderEmail);
    cy.visit(`/${Cypress.env("workspaceSlug")}`);
    cy.get(commonSelectors.homePageLogo, { timeout: 20000 }).should("be.visible");
    cy.get(commonSelectors.databaseIcon).should("not.exist");
    cy.visit(`/${Cypress.env("workspaceSlug")}/database`);
    cy.location("pathname").should("not.contain", "/database");

    const refused = (label, request) => request.its("status").should((status) => expect(status, label).to.eq(403));
    refused("create table", tooljetDatabaseRequest("POST", "/table", { table_name: uniqueTableName("qa_denied"), columns: [] }));
    refused("alter column", tooljetDatabaseRequest("POST", `/table/${data.tableName}/column`, { column: plainColumn("x") }));
    refused("drop table", tooljetDatabaseRequest("DELETE", `/table/${data.tableName}`));
    refused("bulk upload", tooljetDatabaseRequest("POST", `/table/${data.tableName}/bulk-upload`));
    refused("seed SQL", apiSeedSql(data.tableId, "SELECT 1", data.envs.development));
  });
});

describe("ToolJet Database - SQL mode switched off", () => {
  let tableNames = [];

  before(function () {
    if (!Cypress.env("tjdbSqlModeDisabled")) this.skip();
  });

  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    cy.skipWalkthrough();
    getEnvironmentIds().then((envs) => {
      data.envs = envs;
    });
    data.tableName = uniqueTableName("qa_nosql");
    tableNames.push(data.tableName);
    apiCreateTable(data.tableName, [plainColumn("name")]).then((tableId) => {
      data.tableId = tableId;
    });
    cy.apiCreateApp(`${fake.companyName}-tjdb-nosql-${Date.now()}`);
  });

  afterEach(() => {
    cy.apiLogin();
    apiDropTables(tableNames);
    cy.apiDeleteApp();
  });

  it("should hide the SQL option and seed data, and refuse a SQL query [ATC-01]", () => {
    cy.visit("/my-workspace/database");
    cy.get(tooljetDatabaseSelectors.tableItem(data.tableName), { timeout: 20000 }).click();
    cy.get(tooljetDatabaseSelectors.addNewDataButton).first().click();
    cy.get(tooljetDatabaseSelectors.addNewRowOption).should("be.visible");
    cy.get(tooljetDatabaseSelectors.seedDataOption).should("not.exist");

    cy.apiAddQueryToApp({
      queryName: "sqlQuery",
      options: { operation: "sql_execution", sql_execution: { sqlQuery: `SELECT * FROM ${data.tableName}` } },
      dataSourceName: "tooljetdbdefault",
      dsKind: "tooljetdb",
    });
    cy.openApp();
    openQueryPanel();
    cy.get('[data-cy="list-query-sqlquery"]').click();
    cy.get(tooljetDatabaseSelectors.querySqlModeTab).should("not.exist");
    cy.get(tooljetDatabaseSelectors.queryGuiModeTab).should("not.exist");

    cy.then(() =>
      cy.getAuthHeaders().then((headers) =>
        cy
          .request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/data-queries/${Cypress.env("query-id")}/versions/${Cypress.env("version-id")}/run/${Cypress.env("environmentVersion-id")}`,
            headers: { ...headers, Cookie: `${headers.Cookie}; app_id=${Cypress.env("appId")}` },
            body: {},
            failOnStatusCode: false,
          })
          .then((response) => {
            expect(response.body.status).to.eq("failed");
            expect(response.body.message).to.eq("SQL execution is disabled");
          })
      )
    );
    apiSeedSql(data.tableId, "SELECT 1", data.envs.development).its("status").should("not.eq", 201);
  });
});
