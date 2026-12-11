import { fake } from "Fixtures/fake";
import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import {
  getEnvironmentIds,
  uniqueTableName,
  plainColumn,
  apiCreateTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";
import { openQueryPanel } from "Support/utils/appBuilder/querymanager/queryPanel";

const queryName = "tjdbOps";
const data = {};
let tableNames = [];

// The options are saved by request; the editor shows them and runs the query.
const addQueryAndOpen = (options, operationLabel) => {
  cy.apiAddQueryToApp({ queryName, options, dataSourceName: "tooljetdbdefault", dsKind: "tooljetdb" });
  cy.openApp();
  openQueryPanel();
  cy.get(`[data-cy="list-query-${queryName.toLowerCase()}"]`).click();
  cy.get(tooljetDatabaseSelectors.queryOperationLabel).parent().should("contain.text", operationLabel);
};

const runQueryAndWait = () => {
  cy.intercept("POST", "/api/data-queries/*/versions/*/run/*").as("runQuery");
  cy.get(dataSourceSelector.queryCreateAndRunButton).click();
  return cy.wait("@runQuery").then(({ response }) => {
    expect(response.statusCode).to.equal(201);
    return response.body;
  });
};

const createSeededTable = (prefix, columns, insertSql) => {
  const tableName = uniqueTableName(prefix);
  tableNames.push(tableName);
  return apiCreateTable(tableName, columns).then((tableId) =>
    apiSeedSql(tableId, insertSql, data.devEnvId)
      .its("status")
      .should("equal", 201)
      .then(() => ({ tableId, tableName }))
  );
};

describe("ToolJet Database query operations run from the editor", () => {
  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    getEnvironmentIds().then((envs) => {
      data.devEnvId = envs.development;
    });
    cy.apiCreateApp(`${fake.companyName}-tjdb-ops-${Date.now()}`);
  });

  afterEach(() => {
    cy.apiLogin();
    apiDropTables(tableNames);
    cy.apiDeleteApp();
  });

  it("should join two tables and return the matched rows [ATC-01]", () => {
    createSeededTable(
      "qa_join_owner",
      [plainColumn("name")],
      "INSERT INTO {{self}} (name) VALUES ('ann'), ('bob')"
    ).then((owner) => {
      data.owner = owner;
    });
    cy.then(() =>
      createSeededTable(
        "qa_join_pet",
        [plainColumn("pet"), plainColumn("owner_id", "integer")],
        "INSERT INTO {{self}} (pet, owner_id) VALUES ('cat', 1), ('dog', 2), ('fox', 99)"
      ).then((pet) => {
        data.pet = pet;
      })
    );

    cy.then(() =>
      addQueryAndOpen(
        {
          operation: "join_tables",
          table_id: data.owner.tableId,
          join_table: {
            from: { name: data.owner.tableId, type: "Table" },
            joins: [
              {
                table: data.pet.tableId,
                joinType: "INNER",
                conditions: {
                  operator: "AND",
                  conditionsList: [
                    {
                      operator: "=",
                      leftField: { table: data.owner.tableId, columnName: "id", type: "Column" },
                      rightField: { table: data.pet.tableId, columnName: "owner_id", type: "Column" },
                    },
                  ],
                },
              },
            ],
            fields: [
              { name: "name", table: data.owner.tableId },
              { name: "pet", table: data.pet.tableId },
            ],
          },
        },
        "Join tables"
      )
    );

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal("ok");
      const pairs = body.data.result.map((row) => `${row[`${data.owner.tableName}_name`]}-${row[`${data.pet.tableName}_pet`]}`);
      expect(pairs).to.have.members(["ann-cat", "bob-dog"]);
    });
  });

  it("should update rows by primary key in bulk [ATC-02]", () => {
    createSeededTable("qa_bulk_update", [plainColumn("name")], "INSERT INTO {{self}} (name) VALUES ('a'), ('b'), ('c')").then(
      (table) => {
        data.table = table;
      }
    );

    cy.then(() =>
      addQueryAndOpen(
        {
          operation: "bulk_update_with_primary_key",
          table_id: data.table.tableId,
          bulk_update_with_primary_key: {
            primary_key: ["id"],
            rows_update: '{{[{"id": 1, "name": "a2"}, {"id": 3, "name": "c2"}]}}',
          },
        },
        "Bulk update with primary key"
      )
    );

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal("ok");
    });
    cy.then(() =>
      apiSelectRows(data.table.tableId, data.devEnvId).then((rows) => {
        expect(rows.map((row) => row.name)).to.have.members(["a2", "b", "c2"]);
      })
    );
  });

  it("should upsert rows by primary key in bulk [ATC-03]", () => {
    createSeededTable("qa_bulk_upsert", [plainColumn("name")], "INSERT INTO {{self}} (name) VALUES ('a'), ('b')").then(
      (table) => {
        data.table = table;
      }
    );

    cy.then(() =>
      addQueryAndOpen(
        {
          operation: "bulk_upsert_with_primary_key",
          table_id: data.table.tableId,
          bulk_upsert_with_primary_key: {
            primary_key: ["id"],
            rows: '{{[{"id": 2, "name": "b2"}, {"id": 5, "name": "e"}]}}',
          },
        },
        "Bulk upsert with primary key"
      )
    );

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal("ok");
    });
    cy.then(() =>
      apiSelectRows(data.table.tableId, data.devEnvId).then((rows) => {
        const byId = Object.fromEntries(rows.map((row) => [row.id, row.name]));
        expect(byId).to.deep.include({ 1: "a", 2: "b2", 5: "e" });
      })
    );
  });

  it("should sum and count with a group by [ATC-04]", () => {
    createSeededTable(
      "qa_aggregate",
      [plainColumn("category"), plainColumn("amount", "integer")],
      "INSERT INTO {{self}} (category, amount) VALUES ('x', 10), ('x', 5), ('y', 7)"
    ).then((table) => {
      data.table = table;
    });

    cy.then(() =>
      addQueryAndOpen(
        {
          operation: "list_rows",
          table_id: data.table.tableId,
          list_rows: {
            aggregates: {
              sumAmount: { aggFx: "sum", column: "amount" },
              countAmount: { aggFx: "count", column: "amount" },
            },
            group_by: { [data.table.tableId]: ["category"] },
          },
        },
        "List rows"
      )
    );

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal("ok");
      const name = data.table.tableName;
      const byCategory = Object.fromEntries(
        body.data.map((row) => [row.category, [row[`${name}_amount_sum`], row[`${name}_amount_count`]]])
      );
      expect(byCategory).to.deep.equal({ x: [15, 2], y: [7, 1] });
    });
  });

  it("should filter with operators other than equals [ATC-05]", () => {
    createSeededTable(
      "qa_filters",
      [plainColumn("name"), plainColumn("score", "integer")],
      "INSERT INTO {{self}} (name, score) VALUES ('Alpha', 10), ('beta', 20), ('Gamma', 30), (NULL, 40)"
    ).then((table) => {
      data.table = table;
    });

    const runWithFilter = (filter) =>
      cy.then(() =>
        cy.getAuthHeaders().then((headers) =>
          cy
            .request({
              method: "PATCH",
              url: `${Cypress.env("server_host")}/api/data-queries/${Cypress.env("query-id")}/versions/${Cypress.env("version-id")}`,
              headers: { ...headers, Cookie: `${headers.Cookie}; app_id=${Cypress.env("appId")}` },
              body: {
                options: {
                  operation: "list_rows",
                  table_id: data.table.tableId,
                  list_rows: { where_filters: { f1: { id: "f1", ...filter } } },
                },
              },
            })
            .its("status")
            .should("eq", 200)
        )
      );

    cy.then(() =>
      addQueryAndOpen(
        {
          operation: "list_rows",
          table_id: data.table.tableId,
          list_rows: { where_filters: { f1: { id: "f1", column: "score", operator: "gt", value: "15" } } },
        },
        "List rows"
      )
    );
    runQueryAndWait().then((body) => {
      expect(body.status).to.equal("ok");
      expect(body.data.map((row) => row.score)).to.have.members([20, 30, 40]);
    });

    [
      [{ column: "score", operator: "neq", value: "20" }, [10, 30, 40]],
      [{ column: "name", operator: "ilike", value: "%a" }, [10, 20, 30]],
      [{ column: "name", operator: "is", value: "null" }, [40]],
      [{ column: "score", operator: "lte", value: "20" }, [10, 20]],
    ].forEach(([filter, expectedScores]) => {
      runWithFilter(filter);
      cy.reload();
      openQueryPanel();
      cy.get(`[data-cy="list-query-${queryName.toLowerCase()}"]`).click();
      runQueryAndWait().then((body) => {
        expect(body.status, `${filter.operator} ${filter.value}`).to.equal("ok");
        expect(body.data.map((row) => row.score)).to.have.members(expectedScores);
      });
    });
  });
});
