import {
  getEnvironmentIds,
  uniqueTableName,
  plainColumn,
  apiCreateTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";
import { invalidAuthHeader } from "Support/utils/externalApi";

const data = {};
let tableNames = [];

const parseBody = (body) =>
  body instanceof ArrayBuffer ? JSON.parse(new TextDecoder().decode(body)) : body;

const sendCsv = (action, csv, authorization = Cypress.env("AUTH_TOKEN")) => {
  const formData = new FormData();
  formData.append("file", new Blob([csv], { type: "text/csv" }), `${action}.csv`);
  return cy
    .request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/ext/workspace/${Cypress.env("workspaceId")}/tooljet-db/tables/${data.tableName}/${action}`,
      headers: { Authorization: authorization },
      body: formData,
      failOnStatusCode: false,
    })
    .then((response) => ({ status: response.status, body: parseBody(response.body) }));
};

const rowsByName = () =>
  apiSelectRows(data.tableId, data.envs.development).then((rows) =>
    Object.fromEntries(rows.map((row) => [row.name, row]))
  );

describe("External API - ToolJet DB rows by CSV", () => {
  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    getEnvironmentIds().then((envs) => {
      data.envs = envs;
    });
    data.tableName = uniqueTableName("qa_ext_csv");
    tableNames.push(data.tableName);
    apiCreateTable(data.tableName, [plainColumn("name"), plainColumn("qty", "integer")]).then((tableId) => {
      data.tableId = tableId;
    });
  });

  afterEach(() => {
    cy.apiLogin();
    apiDropTables(tableNames);
  });

  it("should import rows from a CSV file and refuse a bad token [ATC-01]", () => {
    sendCsv("import", "name,qty\nann,1\nbob,2\n").then((response) => {
      expect(response.status).to.be.within(200, 201);
    });
    rowsByName().then((rows) => {
      expect(Object.keys(rows)).to.have.members(["ann", "bob"]);
      expect(rows.bob.qty).to.eq(2);
    });

    sendCsv("import", "name,qty\nmallory,9\n", invalidAuthHeader.Authorization).its("status").should("eq", 403);
    rowsByName().then((rows) => expect(rows).to.not.have.property("mallory"));
  });

  it("should update rows by id from a CSV file [ATC-02]", () => {
    apiSeedSql(data.tableId, "INSERT INTO {{self}} (name, qty) VALUES ('ann', 1), ('bob', 2), ('cy', 3)", data.envs.development)
      .its("status")
      .should("eq", 201);

    sendCsv("update", "id,name,qty\n1,ann,10\n3,cy,30\n").then((response) => {
      expect(response.status).to.be.within(200, 201);
    });
    rowsByName().then((rows) => {
      expect(rows.ann.qty).to.eq(10);
      expect(rows.bob.qty).to.eq(2);
      expect(rows.cy.qty).to.eq(30);
    });
  });

  it("should delete rows by id from a CSV file [ATC-03]", () => {
    apiSeedSql(data.tableId, "INSERT INTO {{self}} (name, qty) VALUES ('ann', 1), ('bob', 2), ('cy', 3)", data.envs.development)
      .its("status")
      .should("eq", 201);

    sendCsv("delete", "id\n1\n3\n").then((response) => {
      expect(response.status).to.be.within(200, 201);
    });
    rowsByName().then((rows) => {
      expect(Object.keys(rows)).to.deep.eq(["bob"]);
    });
  });
});
