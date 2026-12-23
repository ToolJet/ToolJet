import { commonSelectors } from "Selectors/common";
import { tjdbExportSelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { commonText } from "Texts/common";
import { exportAppModalText } from "Texts/platform/exportImport";
import { selectAppCardOption } from "Support/utils/common";
import {
  archiveTjdbPermissionWorkspace,
  expectNoTjdbDatabasePage,
  loginToTjdbWorkspace,
  narrowBuilderTjdbRow,
  onboardTjdbUser,
  openTjdbDatabasePage,
  restoreBuilderTjdbRow,
  setupTjdbPermissionTables,
  tjdbEntityName,
  tjdbPermissionRequest,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiAddTableQuery,
  apiBaselineReport,
  apiCreateResource,
  apiDeleteResource,
  apiDependents,
  apiDropTables,
  apiMigrations,
  dbQuery,
  plainColumn,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

describe("ToolJet Database — export without rights and read-only routes", () => {
  let ctx;
  let builder;
  let tables;

  beforeEach(() => {
    setupTjdbPermissionTables().then((setup) => {
      ctx = setup;
      tables = [setup.t1.name, setup.t2.name];
    });
    cy.skipWalkthrough();
    onboardTjdbUser("builder").then((email) => (builder = email));
    narrowBuilderTjdbRow();
    cy.apiUpdateGroupPermission("builder", { tjdbCreate: false, tjdbDelete: false });
  });

  afterEach(() => {
    restoreBuilderTjdbRow();
    cy.then(() => Cypress.env("tjdbPermissionWorkspace") && cy.apiUpdateGroupPermission("builder", { tjdbCreate: true, tjdbDelete: true }));
    cy.then(() => apiDropTables(tables || []));
    archiveTjdbPermissionWorkspace();
  });

  it("should let a builder without ToolJet Database rights export an app with its table, and the import has no creator", () => {
    const appName = tjdbEntityName("export");
    apiCreateResource("front-end", appName).then((app) => {
      apiAddTableQuery(app, ctx.t1.id, "q_export");
      loginToTjdbWorkspace(builder);
      cy.intercept("POST", "**/api/v2/resources/export").as("export");
      cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}`);
      selectAppCardOption(appName, commonSelectors.appCardOptions(commonText.exportAppOption));
      cy.get(tjdbExportSelectors.modalCheckbox).parent().contains("Export ToolJet table schema").should("be.visible");
      cy.get(commonSelectors.buttonSelector(exportAppModalText.exportAll)).click();
      cy.wait("@export").then((call) => {
        expect(call.response.statusCode, "export from the UI as a builder without ToolJet Database rights").to.eq(201);
        expect(JSON.stringify(call.request.body)).to.include(ctx.t1.id);
        const exportedTables = (call.response.body.tooljet_database || []).map((table) => table.table_name);
        expect(exportedTables).to.include(ctx.t1.name);
      });
      tjdbPermissionRequest("POST", "/v2/resources/export", {
        app: [{ id: app.id, search_params: { version_id: app.versionId } }],
        tooljet_database: [{ table_id: ctx.t1.id }],
        organization_id: Cypress.env("workspaceId"),
      }).then((exported) => {
        expect(exported.status).to.eq(201);
        const imported = {
          ...exported.body,
          organization_id: Cypress.env("workspaceId"),
          app: exported.body.app.map((item) => ({ ...item, appName: `${appName}-copy` })),
        };
        // an import reuses a table of the same name, so the original app and table go first
        loginToTjdbWorkspace();
        apiDeleteResource(app.id);
        tooljetDatabaseRequest("DELETE", `/table/${ctx.t1.name}`).its("status").should("eq", 200);
        loginToTjdbWorkspace(builder);
        tjdbPermissionRequest("POST", "/v2/resources/import", imported).then((importResponse) => {
          expect(importResponse.status).to.eq(201);
          dbQuery(
            `SELECT table_name, created_by FROM internal_tables WHERE table_name = '${ctx.t1.name}' AND id <> '${ctx.t1.id}'`
          ).then((result) => {
            const copy = (result.rows || result)[0];
            expect(copy, "imported table").to.exist;
            expect(copy.created_by, "imported table has no creator").to.eq(null);
            tooljetDatabaseRequest("POST", `/table/${copy.table_name}/column`, { column: plainColumn("x") })
              .its("status")
              .should("eq", 403);
          });
        });
      });
    });
  });

  it("should let a builder without Edit read the baseline report, migrations and dependents, and refuse an end user", () => {
    onboardTjdbUser("end-user").then((endUser) => {
      loginToTjdbWorkspace(builder);
      apiBaselineReport().its("status").should("eq", 200);
      apiMigrations(ctx.t2.id).its("status").should("eq", 200);
      apiDependents(ctx.t2.id).its("status").should("eq", 200);
      // Delete shows every table on the Database page without giving Edit, so the history is readable there
      loginToTjdbWorkspace();
      cy.apiUpdateGroupPermission("builder", { tjdbCreate: false, tjdbDelete: true });
      loginToTjdbWorkspace(builder);
      openTjdbDatabasePage();
      // the migration chain loads when a table is selected
      cy.intercept("GET", "**/api/tooljet-db/organizations/*/table/*/migrations").as("migrations");
      cy.get(tjdb.tableItem(ctx.t2.name)).click();
      cy.wait("@migrations").its("response.statusCode").should("eq", 200);
      cy.get(tjdb.columnHeader("id")).should("be.visible");
      cy.get(tjdb.historyButton).click();
      cy.get(tjdb.drawer).should("be.visible");
      cy.get(tjdb.drawerRow).should("have.length.at.least", 1);
      cy.get(tjdb.newMigrationButton).should("not.exist");
      loginToTjdbWorkspace(endUser);
      expectNoTjdbDatabasePage();
      apiBaselineReport().its("status").should("eq", 403);
    });
  });
});
