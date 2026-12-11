import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import {
  plainColumn,
  uniqueTableName,
  apiCreateTable,
  apiAddColumn,
  apiViewTable,
  apiPromote,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
  getEnvironmentIds,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

describe("ToolJet Database - column defaults, value checks and renamed parents", () => {
  let envs;
  let tableNames = [];

  const trackedTable = (prefix, columns, foreignKeys) => {
    const name = uniqueTableName(prefix);
    tableNames.push(name);
    return apiCreateTable(name, columns, foreignKeys).then((id) => ({ id, name }));
  };

  const openTable = (name) => {
    cy.visit("/my-workspace/database");
    cy.get(tooljetDatabaseSelectors.tableItem(name), { timeout: 20000 }).click();
    cy.get(tooljetDatabaseSelectors.columnHeader("id")).should("be.visible");
  };

  const confirmMigration = () => {
    cy.get(tooljetDatabaseSelectors.migrationModal).should("be.visible");
    cy.get(tooljetDatabaseSelectors.migrationRun).click();
    cy.get(tooljetDatabaseSelectors.migrationModal).should("not.exist");
  };

  const proxyInsert = (tableId, body) =>
    cy.getAuthHeaders().then((headers) =>
      cy.request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/tooljet-db/proxy/${tableId}?environment_id=${envs.development}`,
        headers: { ...headers, "Content-Type": "application/json", Prefer: "return=representation" },
        body,
        failOnStatusCode: false,
      })
    );

  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    cy.skipWalkthrough();
    getEnvironmentIds().then((ids) => {
      envs = ids;
    });
  });

  afterEach(() => {
    apiDropTables(tableNames);
  });

  // Open bug: the jsonb default from the column form is not applied to new rows.
  it("should apply a jsonb column default set in the column form to new rows [ATC-01]", () => {
    trackedTable("qa_jsonb_default").then((table) => {
      cy.intercept("POST", "**/api/tooljet-db/organizations/*/table/*/column").as("addColumn");
      openTable(table.name);
      cy.get(tooljetDatabaseSelectors.addColumnPlus).click();
      cy.get(tooljetDatabaseSelectors.columnNameInput).type("meta");
      cy.get(tooljetDatabaseSelectors.dataTypeDropdown).click();
      cy.contains(tooljetDatabaseSelectors.dropdownOption, /^jsonb/).click();
      cy.get('[data-cy="default-value-input-field"]').type('{"plan":"free"}', { parseSpecialCharSequences: false });
      cy.get(tooljetDatabaseSelectors.createButton).click();
      confirmMigration();
      cy.wait("@addColumn").then(({ request, response }) => {
        expect(response.statusCode).to.eq(201);
        expect(request.body.column.column_default).to.include("free");
      });

      apiSeedSql(table.id, "INSERT INTO {{self}} (name) VALUES ('new-row')", envs.development).its("status").should("eq", 201);
      apiSelectRows(table.id, envs.development).then((rows) => {
        expect(rows[0].meta).to.deep.eq({ plan: "free" });
      });
    });
  });

  // Open bug: partial boolean text such as "tr" is stored as true instead of being refused.
  it("should refuse a row write with partial boolean text [ATC-02]", () => {
    trackedTable("qa_bool_text", [plainColumn("name"), plainColumn("active", "boolean")]).then((table) => {
      proxyInsert(table.id, { name: "full", active: "true" }).its("status").should("be.within", 200, 299);
      ["tr", "fa", "ye"].forEach((partial) => {
        proxyInsert(table.id, { name: `partial-${partial}`, active: partial }).then((response) => {
          expect(response.status, `active=${partial}`).to.be.within(400, 499);
        });
      });
      apiSelectRows(table.id, envs.development).then((rows) => {
        expect(rows.map((row) => row.name)).to.deep.eq(["full"]);
      });
    });
  });

  it("should promote a child after its parent is renamed and keep the foreign key on the new name [ATC-03]", () => {
    trackedTable("qa_rename_parent").then((parent) => {
      trackedTable("qa_rename_child", [plainColumn("parent_id", "integer")], [
        {
          column_names: ["parent_id"],
          referenced_table_name: parent.name,
          referenced_table_id: parent.id,
          referenced_column_names: ["id"],
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
        },
      ]).then((child) => {
        apiPromote(parent.id, envs.development).its("status").should("eq", 201);
        apiPromote(child.id, envs.development).its("status").should("eq", 201);

        const newParentName = uniqueTableName("qa_renamed");
        cy.intercept("PATCH", "**/api/tooljet-db/organizations/*/table/*").as("renameTable");
        openTable(parent.name);
        cy.get(tooljetDatabaseSelectors.tableItem(parent.name)).trigger("mouseover");
        cy.get(tooljetDatabaseSelectors.tableItem(parent.name)).find(tooljetDatabaseSelectors.tableKebabIcon).click();
        cy.get(tooljetDatabaseSelectors.renameTableOption).click();
        cy.get(tooljetDatabaseSelectors.tableNameInput).clear().type(newParentName);
        cy.get(tooljetDatabaseSelectors.saveChangesButton).click();
        confirmMigration();
        cy.wait("@renameTable").its("response.statusCode").should("eq", 200);
        cy.then(() => {
          tableNames[0] = newParentName;
        });

        apiAddColumn(child.name, plainColumn("note"));
        apiPromote(child.id, envs.development).its("status").should("eq", 201);
        apiPromote(parent.id, envs.development).its("status").should("eq", 201);

        apiViewTable(child.name, envs.staging).then((response) => {
          expect(response.status).to.eq(200);
          expect(response.body.result.columns.map((column) => column.column_name)).to.include("note");
          expect(response.body.result.foreign_keys[0].referenced_table_name).to.eq(newParentName);
        });
        apiViewTable(newParentName, envs.staging).its("status").should("eq", 200);
      });
    });
  });
});
