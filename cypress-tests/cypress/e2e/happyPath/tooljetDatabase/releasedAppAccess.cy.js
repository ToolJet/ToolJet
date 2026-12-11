import { fake } from "Fixtures/fake";
import { commonWidgetSelector } from "Selectors/common";
import {
  getEnvironmentIds,
  uniqueTableName,
  plainColumn,
  apiCreateTable,
  apiPromote,
  apiSeedSql,
  apiDropTables,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

const data = {};
let tableNames = [];

// Released apps run in production, so the table is promoted there and seeded with production rows.
const setUpReleasedApp = () => {
  data.tableName = uniqueTableName("qa_released");
  tableNames.push(data.tableName);
  apiCreateTable(data.tableName, [plainColumn("name")]).then((tableId) => {
    data.tableId = tableId;
  });
  cy.then(() => apiPromote(data.tableId, data.envs.development).its("status").should("eq", 201));
  cy.then(() => apiPromote(data.tableId, data.envs.staging).its("status").should("eq", 201));
  cy.then(() =>
    apiSeedSql(data.tableId, "INSERT INTO {{self}} (name) VALUES ('prod-one'), ('prod-two')", data.envs.production)
      .its("status")
      .should("eq", 201)
  );

  data.appName = `${fake.companyName}-tjdb-released-${Date.now()}`;
  cy.apiCreateApp(data.appName).then(() => {
    data.appId = Cypress.env("appId");
  });
  cy.then(() =>
    cy.apiAddQueryToApp({
      queryName: "listRows",
      options: { operation: "list_rows", table_id: data.tableId, list_rows: {}, runOnPageLoad: true },
      dataSourceName: "tooljetdbdefault",
      dsKind: "tooljetdb",
    })
  );
  cy.apiAddComponentToApp(
    data.appName,
    "text1",
    {},
    "Text",
    "{{(queries.listRows.data || []).map((row) => row.name).join(',')}}"
  );
  cy.getAuthHeaders().then((headers) =>
    cy.request({ url: `${Cypress.env("server_host")}/api/apps/${data.appId}`, headers }).then((app) => {
      Cypress.env("editingVersionId", app.body.editing_version.id);
      Cypress.env("environmentId", app.body.editorEnvironment.id);
    })
  );
  cy.apiPublishDraftVersion("v1");
  cy.apiPromoteAppVersion().then(() => cy.apiPromoteAppVersion(Cypress.env("stagingEnvId")));
  cy.apiReleaseApp(data.appName);
};

const openReleasedAppAndExpectRows = () => {
  cy.intercept("POST", "**/api/data-queries/*/run**").as("runQuery");
  cy.visit(`/applications/${data.appId}`);
  cy.wait("@runQuery").then(({ response }) => {
    expect(response.statusCode).to.be.within(200, 201);
    expect(response.body.status).to.eq("ok");
    expect(response.body.data.map((row) => row.name)).to.have.members(["prod-one", "prod-two"]);
  });
  cy.get(commonWidgetSelector.draggableWidget("text1")).should("contain.text", "prod-one");
};

describe("ToolJet Database - queries in a released app", () => {
  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    getEnvironmentIds().then((envs) => {
      data.envs = envs;
    });
    setUpReleasedApp();
  });

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => cy.apiDeleteApp(data.appId));
    cy.then(() => apiDropTables(tableNames));
  });

  it("should show a public app's ToolJet DB rows to a visitor who is not logged in [ATC-01]", () => {
    cy.apiMakeAppPublic(data.appId);
    cy.apiLogout();
    cy.clearCookies();
    openReleasedAppAndExpectRows();
  });

  it("should run the ToolJet DB query for an end user who opens the released app [ATC-02]", () => {
    data.email = `tjdb-viewer-${Date.now()}@example.com`;
    cy.apiFullUserOnboarding(fake.firstName, data.email, "end-user", "password", "My workspace");
    cy.apiLogin();
    cy.then(() => cy.apiLogin(data.email, "password"));
    openReleasedAppAndExpectRows();
  });
});
