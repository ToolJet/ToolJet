import { groupsSelector } from "Selectors/platform/manageGroups";
import { tjdbGroupSelectors } from "Selectors/platform/tooljetDatabasePermissions";
import {
  addColumnFromUi,
  addRowFromUi,
  cleanupWorkspace,
  createAppWithQueries,
  createTableFromUi,
  deleteTableFromUi,
  expectDatabasePage,
  expectGroupSaved,
  expectNoDatabasePage,
  expectPicker,
  expectRun,
  inviteUser,
  letEndUsersViewApps,
  listRowsOnPageLoad,
  loginAs,
  openAddTjdbModal,
  openDatabasePage,
  openEditor,
  openGranular,
  openGroup,
  openQuery,
  openReleasedApp,
  openTable,
  previewQuery,
  releaseApp,
  setupWorkspace,
  tjdbPermissionMessages,
  tjdbProxy,
  tjdbTableName,
  visibleGroupControl,
} from "Support/utils/platform/tooljetDatabasePermissions";
import { apiBaselineReport, apiSelectRows } from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

// a viewer runs /data-queries/:id/run; the editor runs /data-queries/:id/versions/:vid/run
const queryRunRoute = /\/api\/data-queries\/[^/]+(\/versions\/[^/]+)?\/run/;

describe("ToolJet Database — default role permissions", () => {
  afterEach(() => cleanupWorkspace());

  it("should let an admin see every table, create one, add a row, delete a table and run queries", () => {
    setupWorkspace().then((ws) => {
      const created = tjdbTableName("adm");
      createAppWithQueries([["q_t2", ws.t2.id]]).then((app) => {
        openDatabasePage();
        expectDatabasePage({ createEnabled: true, tables: [ws.t1.name, ws.t2.name] });
        createTableFromUi(created);
        openTable(ws.t1.name);
        addRowFromUi("by-admin");
        deleteTableFromUi(created);
        apiSelectRows(ws.t1.id, ws.envs.development).then((rows) =>
          expect(rows.map((row) => row.name)).to.include("by-admin")
        );

        openEditor(app);
        openQuery("q_t2");
        expectPicker([ws.t1.name, ws.t2.name]);
        previewQuery().then((response) => {
          expectRun(response, ws.t2.name, "ok");
          expect(response.body.data.map((row) => row.name)).to.deep.eq(["two"]);
        });
      });
    });
  });

  it("should let a default builder create, change and delete tables and use every table in the editor", () => {
    setupWorkspace().then((ws) => {
      const created = tjdbTableName("bld");
      createAppWithQueries([["q_t1", ws.t1.id]]).then((app) => {
        inviteUser("builder").then((builder) => {
          loginAs(builder);
          openDatabasePage();
          expectDatabasePage({ createEnabled: true, tables: [ws.t1.name, ws.t2.name] });
          createTableFromUi(created);
          openTable(ws.t1.name);
          addColumnFromUi("extra");
          addRowFromUi("by-builder");
          deleteTableFromUi(created);

          openEditor(app);
          openQuery("q_t1");
          expectPicker([ws.t1.name, ws.t2.name]);
          previewQuery().then((response) => expectRun(response, ws.t1.name, "ok"));

          loginAs();
          apiSelectRows(ws.t1.id, ws.envs.development).then((rows) =>
            expect(rows.map((row) => row.name)).to.include("by-builder")
          );
        });
      });
    });
  });

  it("should keep an end user off the Database page and the proxy while released-app queries run on every table", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([
        ["q_t1", ws.t1.id, listRowsOnPageLoad],
        ["q_t2", ws.t2.id, listRowsOnPageLoad],
      ]).then((app) => {
        inviteUser("end-user").then((endUser) => {
          letEndUsersViewApps();
          releaseApp(app, ws, [ws.t1, ws.t2]);

          loginAs(endUser);
          expectNoDatabasePage();
          apiBaselineReport().its("status").should("eq", 403);
          tjdbProxy("GET", ws.t1.id, ws.envs.development).its("status").should("eq", 403);
          tjdbProxy("POST", ws.t1.id, ws.envs.development, { body: { name: "x" } }).its("status").should("eq", 403);

          cy.intercept("POST", queryRunRoute).as("run");
          openReleasedApp(app);
          cy.wait(["@run", "@run"]).then((calls) =>
            calls.forEach((call) => expectRun({ status: call.response.statusCode, body: call.response.body }, "", "ok"))
          );
          cy.contains(tjdbPermissionMessages.restricted(ws.t1.name)).should("not.exist");

          loginAs();
          apiSelectRows(ws.t1.id, ws.envs.development).then((rows) => expect(rows).to.have.length(1));
        });
      });
    });
  });

  it("should show the default ToolJet Database permissions of the Admin, Builder and End-user groups", () => {
    setupWorkspace().then(() => {
      cy.apiGetGroupId("builder").then((builderId) =>
        expectGroupSaved(builderId, { create: true, delete: true, rows: [{ tables: "all", level: "edit" }] })
      );

      openGroup("builder", groupsSelector.permissionsLink);
      cy.get(tjdbGroupSelectors.createLabel).should("have.text", "Create");
      cy.get(tjdbGroupSelectors.createHelper).should("contain.text", "Create tables in this workspace");
      cy.get(tjdbGroupSelectors.deleteLabel).should("have.text", "Delete");
      cy.get(tjdbGroupSelectors.deleteHelper).should("contain.text", "Delete any table in this workspace");
      cy.get(tjdbGroupSelectors.createBox).should("be.checked").and("be.enabled");
      cy.get(tjdbGroupSelectors.deleteBox).should("be.checked").and("be.enabled");

      openGranular("builder");
      cy.get(tjdbGroupSelectors.tjdbRow).should("be.visible").and("contain.text", "All tables");
      cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked").and("be.enabled");
      cy.get(tjdbGroupSelectors.tjdbRowEditHelper).should("have.text", "Change tables, columns & rows");

      openGranular("admin");
      cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", "All tables");
      cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked").and("be.disabled");
      cy.get(tjdbGroupSelectors.tjdbRowRestrict).should("be.disabled");

      openGranular("end-user");
      openAddTjdbModal();
      cy.get(tjdbGroupSelectors.modalEdit).should("be.disabled");
      cy.get(tjdbGroupSelectors.modalBuildWith).should("be.disabled");
      cy.get(tjdbGroupSelectors.modalRestrict).should("be.enabled");
      visibleGroupControl(tjdbGroupSelectors.modalCancel).click();
    });
  });
});
