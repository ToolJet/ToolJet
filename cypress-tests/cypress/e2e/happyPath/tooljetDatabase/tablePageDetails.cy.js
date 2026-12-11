import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import { commonSelectors } from "Selectors/common";
import {
  plainColumn,
  uniqueTableName,
  apiCreateTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
  getEnvironmentIds,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

describe("ToolJet Database - table page details", () => {
  let envs;
  let table;
  let tableNames = [];

  const openTable = (name) => {
    cy.visit("/my-workspace/database");
    cy.get(tooljetDatabaseSelectors.tableItem(name), { timeout: 20000 }).click();
    cy.get(tooljetDatabaseSelectors.columnHeader("id")).should("be.visible");
  };

  const rowById = (id) => apiSelectRows(table.id, envs.development).then((rows) => rows.find((row) => row.id === id));

  const openCellMenu = (rowId, column) => {
    cy.get(tooljetDatabaseSelectors.cell(rowId, column)).click();
    cy.get("#edit-input-blur").should("exist");
  };

  const toggleCellMenuSwitch = (label) =>
    cy.contains("span", label).closest(".d-flex.align-items-center").find("input.form-check-input").check({ force: true });

  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    cy.skipWalkthrough();
    getEnvironmentIds().then((ids) => {
      envs = ids;
    });
    const name = uniqueTableName("qa_grid");
    tableNames.push(name);
    apiCreateTable(name, [plainColumn("name"), { ...plainColumn("status"), column_default: "open" }]).then((id) => {
      table = { id, name };
      apiSeedSql(id, "INSERT INTO {{self}} (name, status) VALUES ('ada', 'closed'), ('bob', 'closed')", envs.development)
        .its("status")
        .should("eq", 201);
    });
    cy.intercept("PATCH", "**/api/tooljet-db/proxy/*").as("updateRow");
  });

  afterEach(() => {
    apiDropTables(tableNames);
  });

  it("should set a cell to null from the cell menu [ATC-01]", () => {
    openTable(table.name);
    openCellMenu("1", "name");
    toggleCellMenuSwitch("Set to null");
    cy.contains("button", "Save").click();

    cy.wait("@updateRow").then(({ request, response }) => {
      expect(response.statusCode).to.be.within(200, 299);
      expect(request.body).to.deep.include({ name: null });
    });
    cy.get(tooljetDatabaseSelectors.cell("1", "name")).should("contain.text", "Null");
    rowById(1).its("name").should("eq", null);
  });

  it("should set a cell to its column default from the cell menu [ATC-02]", () => {
    openTable(table.name);
    openCellMenu("1", "status");
    toggleCellMenuSwitch("Set to default");
    cy.contains("button", "Save").click();

    cy.wait("@updateRow").its("response.statusCode").should("be.within", 200, 299);
    cy.get(tooljetDatabaseSelectors.cell("1", "status")).should("contain.text", "open");
    rowById(1).its("status").should("eq", "open");
  });

  it("should edit a cell in place and save it with Enter [ATC-03]", () => {
    openTable(table.name);
    openCellMenu("2", "name");
    cy.get("#edit-input-blur").clear().type("bob-inline{enter}");

    cy.wait("@updateRow").then(({ request, response }) => {
      expect(response.statusCode).to.be.within(200, 299);
      expect(request.url).to.include("id=eq.2");
      expect(request.body).to.deep.include({ name: "bob-inline" });
    });
    cy.get(tooljetDatabaseSelectors.cell("2", "name")).should("contain.text", "bob-inline");
    rowById(2).its("name").should("eq", "bob-inline");
  });

  it("should page through rows and change the page size [ATC-04]", () => {
    apiSeedSql(
      table.id,
      "INSERT INTO {{self}} (name) SELECT 'row-' || g FROM generate_series(1, 58) AS g",
      envs.development
    )
      .its("status")
      .should("eq", 201);

    cy.intercept("GET", "**/api/tooljet-db/proxy/*").as("listRows");
    openTable(table.name);
    cy.get('[data-cy="total-records-section"]').should("contain.text", "1 - 50 of 60 Records");
    cy.get('[data-cy="total-page-number-2"]').should("exist");

    cy.get('[data-cy="pagination-section"] button').last().click();
    cy.wait("@listRows").its("request.url").should("include", "offset=50");
    cy.get('[data-cy="total-records-section"]').should("contain.text", "51 - 60 of 60 Records");
    cy.get('[data-cy="current-page-number-2"]').should("exist");

    cy.get('[data-cy="records-dropdown-field"]').click();
    cy.contains('[class*="option"]', "100 records").click();
    cy.wait("@listRows").its("request.url").should("include", "limit=100");
    cy.get('[data-cy="total-records-section"]').should("contain.text", "1 - 60 of 60 Records");
    cy.get('[data-cy="total-page-number-1"]').should("exist");
  });

  it("should save Null from the edit row form [ATC-05]", () => {
    openTable(table.name);
    cy.get(tooljetDatabaseSelectors.rowOf("1")).closest("tr").find('input[type="checkbox"]').first().check({ force: true });
    cy.get(tooljetDatabaseSelectors.editRowButton).click();
    // The primary key has no Null tab, so the first one belongs to "name".
    cy.get(".row-tab-content").filter(':contains("Null")').first().click();
    cy.get(commonSelectors.buttonSelector("Save changes")).click();

    cy.wait("@updateRow").then(({ request, response }) => {
      expect(response.statusCode).to.be.within(200, 299);
      expect(request.body).to.deep.include({ name: null });
    });
    rowById(1).its("name").should("eq", null);
  });
});
