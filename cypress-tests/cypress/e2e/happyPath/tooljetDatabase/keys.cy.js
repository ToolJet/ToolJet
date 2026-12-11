import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import { commonSelectors } from "Selectors/common";
import {
  plainColumn,
  uniqueTableName,
  apiCreateTable,
  apiViewTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
  getEnvironmentIds,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

describe("ToolJet Database - primary and foreign keys", () => {
  let envs;
  let tableNames = [];

  const trackedTable = (prefix, columns, foreignKeys) => {
    const name = uniqueTableName(prefix);
    tableNames.push(name);
    return apiCreateTable(name, columns, foreignKeys).then((id) => ({ id, name }));
  };

  const foreignKeyTo = (referenced, onDelete) => [
    {
      column_names: ["parent_id"],
      referenced_table_name: referenced.name,
      referenced_table_id: referenced.id,
      referenced_column_names: ["id"],
      on_update: "NO ACTION",
      on_delete: onDelete,
    },
  ];

  const seed = (table, sql) => apiSeedSql(table.id, sql, envs.development).its("status").should("eq", 201);

  const openTable = (name) => {
    cy.visit("/my-workspace/database");
    cy.get(tooljetDatabaseSelectors.tableItem(name), { timeout: 20000 }).click();
  };

  const deleteRowFromGrid = (rowId) => {
    cy.get(tooljetDatabaseSelectors.rowOf(rowId)).closest("tr").find('input[type="checkbox"]').first().check({ force: true });
    cy.get(tooljetDatabaseSelectors.deleteRowsButton).click();
    cy.get(".modal-content").contains("button", "Delete").click();
  };

  const openForeignKeyEditor = (tableName) => {
    openTable(tableName);
    cy.get(tooljetDatabaseSelectors.tableItem(tableName)).trigger("mouseover");
    cy.get(tooljetDatabaseSelectors.tableItem(tableName)).find(tooljetDatabaseSelectors.tableKebabIcon).click();
    cy.get(tooljetDatabaseSelectors.renameTableOption).click();
    cy.contains("Foreign key relation").should("be.visible");
    cy.get(".editForeignkey").first().click({ force: true });
  };

  // Schema changes on this line may ask for a migration confirmation first.
  const confirmMigrationIfAsked = () =>
    cy.get("body").then(($body) => {
      if ($body.find(tooljetDatabaseSelectors.migrationRun).length) cy.get(tooljetDatabaseSelectors.migrationRun).click();
    });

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

  it("should create a table with a two-column primary key and refuse a duplicate pair from the add row form [ATC-01]", () => {
    const name = uniqueTableName("qa_composite_pk");
    tableNames.push(name);
    tooljetDatabaseRequest("POST", "/table", {
      table_name: name,
      columns: [
        { column_name: "region", data_type: "character varying", constraints_type: { is_primary_key: true, is_not_null: true, is_unique: false } },
        { column_name: "code", data_type: "integer", constraints_type: { is_primary_key: true, is_not_null: true, is_unique: false } },
        plainColumn("label"),
      ],
      foreign_keys: [],
    }).then((response) => {
      expect(response.status).to.eq(201);
    });
    cy.then(() =>
      apiViewTable(name, envs.development).then((response) => {
        const primaryKeys = response.body.result.columns
          .filter((column) => column.constraints_type?.is_primary_key)
          .map((column) => column.column_name);
        expect(primaryKeys).to.have.members(["region", "code"]);
      })
    );

    cy.intercept("POST", "**/api/tooljet-db/proxy/*").as("insertRow");
    openTable(name);
    cy.get(tooljetDatabaseSelectors.columnHeader("region")).should("be.visible");
    cy.get(tooljetDatabaseSelectors.columnHeader("code")).should("be.visible");

    const addRow = (region, code) => {
      cy.get(tooljetDatabaseSelectors.addNewDataButton).first().click();
      cy.get(tooljetDatabaseSelectors.addNewRowOption).click();
      cy.get(tooljetDatabaseSelectors.rowInput("region")).type(region);
      cy.get(tooljetDatabaseSelectors.rowInput("code")).type(code);
      cy.get(commonSelectors.buttonSelector("Create")).click();
    };

    addRow("eu", "1");
    cy.wait("@insertRow").its("response.statusCode").should("be.within", 200, 299);
    addRow("eu", "2");
    cy.wait("@insertRow").its("response.statusCode").should("be.within", 200, 299);
    addRow("eu", "1");
    cy.wait("@insertRow").its("response.statusCode").should("be.within", 400, 499);
    cy.get(commonSelectors.toastMessage).should("contain.text", "duplicate");
  });

  it("should refuse to delete a parent row that a Restrict foreign key still references [ATC-02]", () => {
    trackedTable("qa_restrict_parent").then((parent) => {
      trackedTable("qa_restrict_child", [plainColumn("parent_id", "integer")], foreignKeyTo(parent, "RESTRICT")).then(
        (child) => {
          seed(parent, "INSERT INTO {{self}} (name) VALUES ('p1'), ('p2')");
          seed(child, "INSERT INTO {{self}} (parent_id) VALUES (1)");

          cy.intercept("DELETE", "**/api/tooljet-db/proxy/*").as("deleteRow");
          openTable(parent.name);
          deleteRowFromGrid(1);
          cy.wait("@deleteRow").its("response.statusCode").should("be.within", 400, 499);
          cy.get(commonSelectors.toastMessage).should("be.visible");
          apiSelectRows(parent.id, envs.development).then((rows) => {
            expect(rows.map((row) => row.id)).to.include(1);
          });

          // The unreferenced parent row can still go.
          deleteRowFromGrid(2);
          cy.wait("@deleteRow").its("response.statusCode").should("be.within", 200, 299);
          apiSelectRows(parent.id, envs.development).then((rows) => {
            expect(rows.map((row) => row.id)).to.deep.eq([1]);
          });
        }
      );
    });
  });

  it("should point child rows at the column default when a Set default parent row is deleted [ATC-03]", () => {
    trackedTable("qa_setdefault_parent").then((parent) => {
      trackedTable(
        "qa_setdefault_child",
        [{ ...plainColumn("parent_id", "integer"), column_default: "1" }],
        foreignKeyTo(parent, "SET DEFAULT")
      ).then((child) => {
        seed(parent, "INSERT INTO {{self}} (name) VALUES ('fallback'), ('p2')");
        seed(child, "INSERT INTO {{self}} (parent_id) VALUES (2), (2)");

        cy.intercept("DELETE", "**/api/tooljet-db/proxy/*").as("deleteRow");
        openTable(parent.name);
        deleteRowFromGrid(2);
        cy.wait("@deleteRow").its("response.statusCode").should("be.within", 200, 299);

        apiSelectRows(child.id, envs.development).then((rows) => {
          expect(rows.map((row) => row.parent_id)).to.deep.eq([1, 1]);
        });
      });
    });
  });

  it("should edit and then delete a foreign key from the edit table drawer [ATC-04]", () => {
    trackedTable("qa_fk_edit_parent").then((parent) => {
      trackedTable("qa_fk_edit_child", [plainColumn("parent_id", "integer")], foreignKeyTo(parent, "CASCADE")).then(
        (child) => {
          cy.intercept("PUT", "**/table/*/foreignkey").as("editForeignKey");
          cy.intercept("DELETE", "**/table/*/foreignkey/*").as("deleteForeignKey");

          openForeignKeyEditor(child.name);
          cy.contains(".keyRelation-column-title", "On remove").parent().find(".foreignKeyAcces-container").click();
          cy.contains('[class*="option"]', "RESTRICT").click({ force: true });
          cy.get(tooljetDatabaseSelectors.saveChangesButton).last().click();
          confirmMigrationIfAsked();
          cy.wait("@editForeignKey").its("response.statusCode").should("eq", 200);
          apiViewTable(child.name, envs.development).then((response) => {
            expect(response.body.result.foreign_keys[0].on_delete).to.eq("RESTRICT");
          });

          openForeignKeyEditor(child.name);
          cy.contains("button", "Delete").click();
          cy.get(commonSelectors.yesButton).click();
          confirmMigrationIfAsked();
          cy.wait("@deleteForeignKey").its("response.statusCode").should("eq", 200);
          apiViewTable(child.name, envs.development).then((response) => {
            expect(response.body.result.foreign_keys || []).to.have.length(0);
          });
        }
      );
    });
  });
});
