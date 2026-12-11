import { commonSelectors } from "Selectors/common";
import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import {
  getEnvironmentIds,
  uniqueTableName,
  plainColumn,
  apiCreateTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

// Needs a licence key named tjdbRowCap whose ToolJet DB row cap equals Cypress.env("tjdbRowCap").
const rowLimitMessage = "You've reached your limit of rows in ToolJet database tables. Upgrade for more.";
const data = {};
let tableNames = [];

describe("License - ToolJet DB row limit", () => {
  before(function () {
    if (!Cypress.env("license_keys")?.tjdbRowCap || !Cypress.env("tjdbRowCap")) this.skip();
  });

  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    cy.skipWalkthrough();
    cy.apiUpdateLicense("tjdbRowCap");
    getEnvironmentIds().then((envs) => {
      data.envs = envs;
    });
    data.tableName = uniqueTableName("qa_row_cap");
    tableNames.push(data.tableName);
    apiCreateTable(data.tableName, [plainColumn("name")]).then((tableId) => {
      data.tableId = tableId;
    });
  });

  afterEach(() => {
    cy.apiLogin();
    apiDropTables(tableNames);
    cy.apiUpdateLicense("valid");
  });

  it("should show the limit message and refuse a new row at the row cap [ATC-01]", () => {
    // The cap counts rows in every table of the workspace; seeding the full cap reaches it either way.
    cy.then(() =>
      apiSeedSql(
        data.tableId,
        `INSERT INTO {{self}} (name) SELECT 'row-' || g FROM generate_series(1, ${Number(Cypress.env("tjdbRowCap"))}) AS g`,
        data.envs.development
      )
        .its("status")
        .should("be.oneOf", [201, 451])
    );

    cy.intercept("POST", "**/api/tooljet-db/proxy/*").as("insertRow");
    cy.visit("/my-workspace/database");
    cy.get(tooljetDatabaseSelectors.tableItem(data.tableName), { timeout: 20000 }).click();
    cy.get(tooljetDatabaseSelectors.addNewDataButton).first().click();
    cy.get(tooljetDatabaseSelectors.addNewRowOption).click();
    cy.get(tooljetDatabaseSelectors.rowInput("name")).type("over-cap");
    cy.get(commonSelectors.buttonSelector("Create")).click();

    cy.wait("@insertRow").then(({ response }) => {
      expect(response.statusCode).to.eq(451);
      expect(response.body.message).to.eq(rowLimitMessage);
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", rowLimitMessage);
    apiSelectRows(data.tableId, data.envs.development).then((rows) => {
      expect(rows.map((row) => row.name)).to.not.include("over-cap");
    });
  });
});
