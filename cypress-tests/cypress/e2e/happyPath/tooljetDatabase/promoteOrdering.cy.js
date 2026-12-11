import { fake } from "Fixtures/fake";
import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import { commonSelectors } from "Selectors/common";
import { commonEeSelectors } from "Selectors/platform/eeCommon";
import {
  plainColumn,
  uniqueTableName,
  apiCreateTable,
  apiViewTable,
  apiPromote,
  apiDropTables,
  getEnvironmentIds,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

describe("ToolJet Database - promote ordering", () => {
  let envs;
  let tableNames = [];
  let cycleTable = null;
  let appCreated = false;

  const trackedTable = (prefix, columns, foreignKeys) => {
    const name = uniqueTableName(prefix);
    tableNames.push(name);
    return apiCreateTable(name, columns, foreignKeys).then((id) => ({ id, name }));
  };

  const foreignKeyTo = (column, referenced) => [
    {
      column_names: [column],
      referenced_table_name: referenced.name,
      referenced_table_id: referenced.id,
      referenced_column_names: ["id"],
      on_update: "NO ACTION",
      on_delete: "NO ACTION",
    },
  ];

  // Opens the table's migration history and runs its promote to the next environment.
  const promoteFromPage = (tableName) => {
    cy.intercept("POST", "**/table/*/promote").as("promoteTable");
    cy.visit("/my-workspace/database");
    cy.get(tooljetDatabaseSelectors.tableItem(tableName), { timeout: 20000 }).click();
    cy.get(tooljetDatabaseSelectors.historyButton).click();
    cy.get(tooljetDatabaseSelectors.drawer).contains("button", "Run in staging").click();
    cy.get(tooljetDatabaseSelectors.drawer).contains("button", "Run in staging").click();
    return cy.wait("@promoteTable");
  };

  const existsIn = (tableName, environmentId) => apiViewTable(tableName, environmentId).its("status");

  beforeEach(() => {
    tableNames = [];
    cycleTable = null;
    appCreated = false;
    cy.apiLogin();
    cy.skipWalkthrough();
    getEnvironmentIds().then((ids) => {
      envs = ids;
    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => {
      if (cycleTable) {
        apiViewTable(cycleTable, envs.development).then((response) => {
          (response.body.result?.foreign_keys || []).forEach((key) =>
            tooljetDatabaseRequest("DELETE", `/table/${cycleTable}/foreignkey/${key.constraint_name || key.id}`)
          );
        });
      }
    });
    cy.then(() => apiDropTables(tableNames));
    cy.then(() => appCreated && cy.apiDeleteApp());
  });

  it("should refuse to promote two tables that reference each other and say why [ATC-01]", () => {
    trackedTable("qa_cycle_a", [plainColumn("b_id", "integer")]).then((tableA) => {
      trackedTable("qa_cycle_b", [plainColumn("a_id", "integer")], foreignKeyTo("a_id", tableA)).then((tableB) => {
        tooljetDatabaseRequest("POST", `/table/${tableA.name}/foreignkey`, {
          foreign_keys: foreignKeyTo("b_id", tableB),
        })
          .its("status")
          .should("eq", 201);
        cycleTable = tableA.name;

        promoteFromPage(tableA.name).then(({ response }) => {
          expect(response.statusCode).to.eq(400);
          expect(response.body.message).to.include(`Cannot promote "${tableA.name}" to staging`);
          expect(response.body.message).to.include(`Promote "${tableB.name}" first`);
        });
        cy.get(commonSelectors.toastMessage).should("contain.text", `Cannot promote "${tableA.name}"`);

        apiPromote(tableB.id, envs.development).then((response) => {
          expect(response.status).to.eq(400);
          expect(response.body.message).to.include(`Promote "${tableA.name}" first`);
        });
        existsIn(tableA.name, envs.staging).should("not.eq", 200);
        existsIn(tableB.name, envs.staging).should("not.eq", 200);
      });
    });
  });

  it("should refuse a grandchild before its parent in a three-level chain and allow it in order [ATC-02]", () => {
    trackedTable("qa_chain_top").then((top) => {
      trackedTable("qa_chain_mid", [plainColumn("parent_id", "integer")], foreignKeyTo("parent_id", top)).then((mid) => {
        trackedTable("qa_chain_low", [plainColumn("parent_id", "integer")], foreignKeyTo("parent_id", mid)).then(
          (low) => {
            promoteFromPage(low.name).then(({ response }) => {
              expect(response.statusCode).to.eq(400);
              expect(response.body.message).to.include(`Cannot promote "${low.name}" to staging`);
              expect(response.body.message).to.include(`Promote "${mid.name}" first`);
            });
            cy.get(commonSelectors.toastMessage).should("contain.text", `Promote "${mid.name}" first`);

            apiPromote(mid.id, envs.development).then((response) => {
              expect(response.status).to.eq(400);
              expect(response.body.message).to.include(`Promote "${top.name}" first`);
            });

            apiPromote(top.id, envs.development).its("status").should("eq", 201);
            apiPromote(mid.id, envs.development).its("status").should("eq", 201);
            promoteFromPage(low.name).its("response.statusCode").should("eq", 201);
            existsIn(low.name, envs.staging).should("eq", 200);
          }
        );
      });
    });
  });

  it("should block promoting an app whose query uses a table missing in the target [ATC-03]", () => {
    trackedTable("qa_app_promote").then((table) => {
      cy.apiCreateApp(`${fake.companyName}-tjdb-promote-${Date.now()}`).then(() => {
        appCreated = true;
      });
      cy.apiAddQueryToApp({
        queryName: "listRows",
        options: { operation: "list_rows", table_id: table.id, list_rows: {} },
        dataSourceName: "tooljetdbdefault",
        dsKind: "tooljetdb",
      });
      cy.apiPublishDraftVersion("v1");
      cy.openApp();

      cy.intercept("PUT", "**/api/v2/apps/*/versions/*/promote").as("promoteApp");
      cy.get(commonEeSelectors.promoteButton).click();
      cy.get(commonEeSelectors.promoteButton).eq(1).click();
      cy.wait("@promoteApp").then(({ response }) => {
        expect(response.statusCode).to.eq(400);
        expect(JSON.stringify(response.body)).to.include(
          `Promote blocked - table \\"${table.name}\\" not available in staging. Promote the table first.`
        );
      });
      cy.get(commonSelectors.toastMessage).should("contain.text", `table "${table.name}" not available in staging`);

      // Once the table is promoted the app follows.
      apiPromote(table.id, envs.development).its("status").should("eq", 201);
      cy.get(commonEeSelectors.promoteButton).first().click();
      cy.get(commonEeSelectors.promoteButton).eq(1).click();
      cy.wait("@promoteApp").its("response.statusCode").should("eq", 200);
    });
  });
});
