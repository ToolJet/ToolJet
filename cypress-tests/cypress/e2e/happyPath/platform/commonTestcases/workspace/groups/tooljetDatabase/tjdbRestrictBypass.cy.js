import { tjdbQuerySelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { apiAddUserToGroup } from "Support/utils/manageGroups";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  createTjdbGroup,
  expectRunNotRestricted,
  expectRunRestricted,
  loginToTjdbWorkspace,
  onboardTjdbUser,
  setupTjdbPermissionTables,
  tjdbBodyText,
  tjdbEntityName,
  tjdbPermissionMessages,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiAddTableQuery,
  apiCreateResource,
  apiDropTables,
  apiRunTableQuery,
  apiSelectRows,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

const previewRoute = /\/api\/data-queries\/[^/]+\/versions\/[^/]+\/preview/;

describe("ToolJet Database — query shapes that must not get past Restrict query run", () => {
  let ctx;
  let builder;
  let group;
  let app;

  const addQuery = (name, tableId, options) => apiAddTableQuery(app, tableId, name, options);

  const runAsBuilder = (queryId) => {
    loginToTjdbWorkspace(builder);
    return cy.then(() => apiRunTableQuery(app, queryId, ctx.envs.development));
  };

  const expectRowsUnchanged = (table, names) => {
    loginToTjdbWorkspace();
    apiSelectRows(table.id, ctx.envs.development).then((rows) =>
      expect(rows.map((row) => row.name), `${table.name} rows unchanged`).to.deep.eq(names)
    );
  };

  beforeEach(() => {
    setupTjdbPermissionTables(["one", "two"]).then((setup) => (ctx = setup));
    cy.skipWalkthrough();
    const appName = tjdbEntityName("app");
    apiCreateResource("front-end", appName).then((resource) => (app = { ...resource, name: appName }));
    onboardTjdbUser("builder").then((email) => (builder = email));
    cy.then(() => createTjdbGroup()).then((created) => (group = created));
    cy.then(() => apiAddUserToGroup(group.id, builder));
    cy.then(() =>
      addTjdbGranularRow(group.id, { canRunQuery: false, tableIds: [ctx.t1.id] }).its("status").should("eq", 201)
    );
  });

  afterEach(() => {
    loginToTjdbWorkspace();
    cy.then(() => ctx && apiDropTables([ctx.t1.name, ctx.t2.name]));
    archiveTjdbPermissionWorkspace();
  });

  it("should refuse bulk update and upsert queries on the restricted table and change no row", () => {
    addQuery("q_upsert", ctx.t1.id, {
      operation: "bulk_upsert_with_primary_key",
      bulk_upsert_with_primary_key: {
        primary_key: ["id"],
        rows: [
          { id: 1, name: "upserted" },
          { id: 99, name: "new-key" },
        ],
      },
    });
    addQuery("q_bulk", ctx.t1.id, {
      operation: "bulk_update_with_primary_key",
      bulk_update_with_primary_key: { primary_key: ["id"], rows_update: [{ id: 1, name: "bulk-updated" }] },
    }).then((bulkQueryId) => {
      runAsBuilder(bulkQueryId).then((response) => expectRunRestricted(response, ctx.t1.name));
    });
    loginToTjdbWorkspace(builder);
    cy.then(() => {
      cy.intercept("GET", `/api/apps/${app.id}`).as("app");
      cy.visit(`/${Cypress.env("workspaceId")}/apps/${app.id}`);
    });
    cy.wait("@app");
    cy.get(tjdbQuerySelectors.queriesButton).should("be.visible");
    openQueriesPanel();
    cy.get(tjdbQuerySelectors.queryListItem("q_upsert")).click();
    cy.intercept("POST", previewRoute).as("preview");
    cy.get(tjdbQuerySelectors.preview).click();
    cy.wait("@preview").then((call) => expectRunRestricted({ body: call.response.body }, ctx.t1.name));
    cy.contains(tjdbPermissionMessages.restricted(ctx.t1.name)).should("be.visible");
    expectRowsUnchanged(ctx.t1, ["one"]);
  });

  it("should refuse saved visual queries that hide the restricted table in the id, a group by or an aggregate", () => {
    const shapes = {
      q_suffix_query: { table: `${ctx.t1.id}?select=*`, options: { operation: "list_rows", list_rows: {} } },
      q_suffix_path: { table: `${ctx.t1.id}/rows`, options: { operation: "list_rows", list_rows: {} } },
      q_suffix_hash: { table: `${ctx.t1.id}#x`, options: { operation: "list_rows", list_rows: {} } },
      q_group_by: {
        table: ctx.t2.id,
        options: { operation: "list_rows", list_rows: { group_by: { [ctx.t1.id]: ["name"] } } },
      },
      q_aggregate: {
        table: ctx.t2.id,
        options: {
          operation: "list_rows",
          list_rows: { aggregates: { a1: { aggFx: "count", column: "id", table_id: ctx.t1.id } } },
        },
      },
    };
    Object.entries(shapes).forEach(([name, shape]) =>
      addQuery(name, shape.table, shape.options).then((queryId) =>
        runAsBuilder(queryId).then((response) => {
          expectRunRestricted(response, ctx.t1.name);
          expect(tjdbBodyText(response.body), `${name}: no rows of the restricted table`).not.to.include('"one"');
        })
      )
    );
    // a table chosen at run time is checked on the resolved id, so the restricted table's rows never come back
    const [head, tail] = [ctx.t1.id.slice(0, 18), ctx.t1.id.slice(18)];
    addQuery("q_dynamic", `{{["${head}", "${tail}"].join("")}}`, { operation: "list_rows", list_rows: {} }).then(
      (queryId) =>
        runAsBuilder(queryId).then((response) => {
          expect(response.body.status, "dynamic table choice does not run on the restricted table").not.to.eq("ok");
          expect(tjdbBodyText(response.body)).not.to.include('"one"');
        })
    );
    // control: the open table runs
    addQuery("q_open", ctx.t2.id, { operation: "list_rows", list_rows: {} }).then((queryId) =>
      runAsBuilder(queryId).then((response) => expectRunNotRestricted(response, ctx.t1.name))
    );
  });

  it("should refuse SQL that reaches the restricted table through an alias, a nested select, UPDATE or INSERT", () => {
    const t1 = `"${ctx.t1.name}"`;
    const statements = {
      q_alias: `SELECT a.name FROM ${t1} AS a`,
      q_nested: `SELECT * FROM (SELECT * FROM ${t1}) AS sub`,
      q_where_in: `SELECT * FROM "${ctx.t2.name}" WHERE id IN (SELECT id FROM ${t1})`,
      q_update: `UPDATE ${t1} SET name = 'sql-updated'`,
      q_insert: `INSERT INTO ${t1} (name) VALUES ('sql-inserted')`,
    };
    Object.entries(statements).forEach(([name, sqlQuery]) =>
      addQuery(name, ctx.t2.id, { operation: "sql_execution", sql_execution: { sqlQuery } }).then((queryId) =>
        runAsBuilder(queryId).then((response) => expectRunRestricted(response, ctx.t1.name))
      )
    );
    addQuery("q_create_row", ctx.t1.id, { operation: "create_row", create_row: { 0: { column: "name", value: "row" } } }).then(
      (queryId) => runAsBuilder(queryId).then((response) => expectRunRestricted(response, ctx.t1.name))
    );
    expectRowsUnchanged(ctx.t1, ["one"]);
  });

  it("should let an anonymous visitor read only the public app's saved query table through the proxy", () => {
    let publicQueryId;
    let privateQueryId;
    addQuery("q_public", ctx.t1.id, { operation: "list_rows", list_rows: {} }).then((id) => (publicQueryId = id));
    cy.then(() => cy.apiMakeAppPublic(app.id));
    const privateName = tjdbEntityName("private");
    apiCreateResource("front-end", privateName).then((resource) =>
      apiAddTableQuery(resource, ctx.t2.id, "q_private").then((id) => (privateQueryId = id))
    );
    const anonymousProxy = (method, tableId, queryId, body) =>
      cy.request({
        method,
        url: `${Cypress.env("server_host")}/api/tooljet-db/proxy/${tableId}?environment_id=${ctx.envs.development}`,
        // an anonymous client has no workspace; the proxy reads the header value "null" as a public request
        headers: { "data-query-id": queryId, "tj-workspace-id": "null" },
        body,
        failOnStatusCode: false,
      });
    cy.clearCookies();
    cy.then(() => anonymousProxy("GET", ctx.t1.id, publicQueryId)).then((response) => {
      expect(response.status, `public read on its own table: ${tjdbBodyText(response.body).slice(0, 200)}`).to.eq(200);
      expect(response.body.map((row) => row.name)).to.deep.eq(["one"]);
    });
    cy.then(() => anonymousProxy("GET", ctx.t2.id, publicQueryId)).then((response) => {
      expect(response.status, "public query id on another table").to.be.within(400, 499);
      expect(tjdbBodyText(response.body)).not.to.include('"two"');
    });
    cy.then(() => anonymousProxy("POST", ctx.t1.id, publicQueryId, { name: "anon-insert" }))
      .its("status")
      .should("be.within", 400, 499);
    cy.then(() => anonymousProxy("GET", ctx.t2.id, privateQueryId)).then((response) => {
      expect(response.status, "a private app's query id").to.be.within(400, 499);
      expect(tjdbBodyText(response.body)).not.to.include('"two"');
    });
    expectRowsUnchanged(ctx.t1, ["one"]);
  });
});
