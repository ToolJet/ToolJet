import { groupsSelector } from "Selectors/platform/manageGroups";
import { tjdbGroupSelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { navigateToManageGroups } from "Support/utils/common";
import { openGroupThreeDotMenu } from "Support/utils/platform/customGroups";
import { apiAssignGroupAdmin } from "Support/utils/platform/groupAdmin";
import {
  addTjdbRow,
  builderWithoutTjdbRights,
  cleanupWorkspace,
  createAppWithQueries,
  createGroup,
  deleteTableFromUi,
  expectDatabasePage,
  expectGroupSaved,
  expectQueryLocked,
  expectRun,
  grantTjdb,
  groupByName,
  groupFlags,
  inviteUser,
  loginAs,
  openAddTjdbModal,
  openDatabasePage,
  openEditor,
  openGranular,
  openGroup,
  openQuery,
  openTjdbRowEdit,
  pickTables,
  setupWorkspace,
  tjdbBodyText,
  tjdbEntityName,
  tjdbPermissionMessages,
  tjdbPermissionRequest,
  tjdbProxy,
  tjdbRowsOfGroup,
  updateTjdbRow,
  visibleGroupControl as visible,
} from "Support/utils/platform/tooljetDatabasePermissions";
import { apiCreateTable, apiRunTableQuery } from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

const addableTablesPath = "/v2/group-permissions/granular-permissions/addable-tooljet-db-tables";

const expectRefusedWith = (response, message, what) => {
  expect(response.status, what).to.eq(400);
  expect(JSON.stringify(response.body), what).to.include(message);
};

const confirmModal = (method, route, expectedStatus) => {
  cy.intercept(method, route).as("modalSave");
  visible(groupsSelector.confimButton).click();
  return cy.wait("@modalSave").its("response.statusCode").should("eq", expectedStatus);
};

describe("Groups — ToolJet Database permissions in the UI", () => {
  afterEach(() => cleanupWorkspace());

  it("should save Create and Delete separately on the Groups page and switch the member's Add table", () => {
    setupWorkspace().then((ws) => {
      inviteUser("builder").then((builder) => {
        cy.intercept("PUT", "**/api/v2/group-permissions/*").as("saveGroup");
        openGroup("builder", groupsSelector.permissionsLink);
        cy.get(tjdbGroupSelectors.createBox).should("be.checked").uncheck();
        cy.wait("@saveGroup").its("response.statusCode").should("eq", 200);
        openGroup("builder", groupsSelector.permissionsLink);
        cy.get(tjdbGroupSelectors.createBox).should("not.be.checked");
        cy.get(tjdbGroupSelectors.deleteBox).should("be.checked");
        groupByName("builder").then((group) => {
          expect(group.tjdbCreate, "Create").to.eq(false);
          expect(group.tjdbDelete, "Delete").to.eq(true);
          expect(group.tjdbCRUD, "combined flag stays on while Delete is on").to.eq(true);
        });

        loginAs(builder);
        openDatabasePage();
        expectDatabasePage({ createEnabled: false, tables: [ws.t1.name, ws.t2.name] });

        loginAs();
        cy.intercept("PUT", "**/api/v2/group-permissions/*").as("saveGroup");
        openGroup("builder", groupsSelector.permissionsLink);
        cy.get(tjdbGroupSelectors.createBox).check();
        cy.wait("@saveGroup").its("response.statusCode").should("eq", 200);
        groupByName("builder").then((group) => expect(group.tjdbCreate, "Create back on").to.eq(true));

        loginAs(builder);
        openDatabasePage();
        expectDatabasePage({ createEnabled: true });
      });
    });
  });

  it("should add a Custom row for chosen tables, switch it to Edit with Restrict, and change the member's access", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([["q_t1", ws.t1.id]]).then((app) => {
        builderWithoutTjdbRights().then(({ email: builder, group }) => {
          openGranular(group.name);
          openAddTjdbModal();
          visible(tjdbGroupSelectors.modalCancel).click();
          expectGroupSaved(group.id, { rows: [] });

          // the add-permission menu stays toggled open behind the closed modal, so start from a fresh page
          openGranular(group.name);
          openAddTjdbModal();
          cy.get(tjdbGroupSelectors.modalBuildWith).should("be.checked");
          cy.get(tjdbGroupSelectors.modalEdit).should("not.be.checked");
          cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("row"));
          pickTables([ws.t1.name]);
          confirmModal("POST", "**/granular-permissions/tooljet-db", 201);
          cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ws.t1.name);
          cy.get(tjdbGroupSelectors.tjdbRowBuildWithHelper).should("have.text", "Use in apps & workflows");
          expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "buildWith" }] });

          loginAs(builder);
          tjdbPermissionRequest("GET", "/authorize").then((response) => {
            const permissions = response.body.tooljet_db_group_permissions;
            expect(permissions.usable_tables_id, "Build with on the picked table").to.include(ws.t1.id);
            expect(permissions.editable_tables_id, "no Edit yet").to.deep.eq([]);
          });
          openDatabasePage();
          expectDatabasePage({ hidden: [ws.t1.name, ws.t2.name] });

          loginAs();
          openGranular(group.name);
          openTjdbRowEdit();
          cy.get(tjdbGroupSelectors.modalEdit).check();
          cy.get(tjdbGroupSelectors.modalRestrict).check();
          confirmModal("PUT", "**/granular-permissions/tooljet-db/*", 200);
          openGranular(group.name);
          cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked");
          cy.get(tjdbGroupSelectors.tjdbRowRestrict).should("be.checked");
          expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "edit", restrict: true }] });

          loginAs(builder);
          openDatabasePage();
          expectDatabasePage({ tables: [ws.t1.name], hidden: [ws.t2.name] });
          apiRunTableQuery(app, app.queryIds.q_t1, ws.envs.development).then((response) =>
            expectRun(response, ws.t1.name, "restricted")
          );

          // a data source row sits next to the ToolJet Database row with its own copy
          loginAs();
          openGranular(group.name);
          visible(groupsSelector.addPermissionButton).click();
          cy.get(groupsSelector.addDatasourceButton).click();
          cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("ds"));
          cy.get(tjdbGroupSelectors.configurePermissionRadio).check();
          confirmModal("POST", "**/granular-permissions/data-source", 201);
          cy.get(tjdbGroupSelectors.dataSourceRow).should("be.visible");
          cy.get(tjdbGroupSelectors.dataSourceConfigure).should("be.checked");
          cy.get(tjdbGroupSelectors.dataSourceConfigureHelper).should("have.text", "Access & edit connection details");
          cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ws.t1.name);
          tjdbPermissionRequest("GET", `/v2/group-permissions/${group.id}/granular-permissions`).then((response) => {
            const granular = response.body.granularPermissions || response.body;
            const dataSourceRow = granular.find((row) => row.type === "data_source");
            expect(dataSourceRow.isAll).to.eq(true);
            expect(dataSourceRow.dataSourcesGroupPermission.canConfigure).to.eq(true);
          });
        });
      });
    });
  });

  it("should allow only a Restrict row on the End-user group", () => {
    setupWorkspace().then(() => {
      cy.apiGetGroupId("end-user").then((endUserGroupId) => {
        const name = tjdbEntityName("restrict");
        openGranular("end-user");
        openAddTjdbModal();
        cy.get(tjdbGroupSelectors.modalEdit).should("be.disabled");
        cy.get(tjdbGroupSelectors.modalBuildWith).should("be.disabled");
        cy.get(tjdbGroupSelectors.modalRestrict).should("be.enabled").check();
        cy.clearAndType(groupsSelector.permissionNameInput, name);
        confirmModal("POST", "**/granular-permissions/tooljet-db", 201);
        cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", "All tables");
        cy.get(tjdbGroupSelectors.tjdbRowRestrict).should("be.checked");
        tjdbRowsOfGroup(endUserGroupId).then((rows) => {
          const row = rows.find((candidate) => candidate.name === name);
          expect(row, "Restrict row saved on the End-user group").to.exist;
          expect(row.tooljetDbTablesGroupPermission.canEdit).to.eq(false);
          expect(row.tooljetDbTablesGroupPermission.canRunQuery).to.eq(false);
        });

        addTjdbRow(endUserGroupId, { tables: "all", level: "edit" }).its("status").should("eq", 400);
        addTjdbRow(endUserGroupId, { tables: "all", level: "buildWith" }).its("status").should("eq", 400);
      });
    });
  });

  it("should ask for a role change before an end user gets ToolJet Database rights through a group", () => {
    setupWorkspace().then(() => {
      inviteUser("end-user").then((endUser) => {
        // adding the end user to a group that already has Edit
        createGroup().then((editGroup) => {
          grantTjdb(editGroup.id, { tables: "all", level: "edit" });
          openGroup(editGroup.name, groupsSelector.usersLink);
          cy.clearAndType(groupsSelector.multiSelectSearchInput, endUser);
          cy.get(tjdbGroupSelectors.userOptionCheckbox).should("have.length", 1).check();
          cy.get(groupsSelector.addUserButton).should("be.enabled").click();
          cy.get(tjdbGroupSelectors.roleChangeModal)
            .filter(":visible")
            .should("contain.text", "Cannot add an end-user to this group")
            .and("contain.text", "change their user role")
            .and("contain.text", endUser);
          tjdbPermissionRequest("GET", `/v2/group-permissions/${editGroup.id}/users`).then((response) =>
            expect(tjdbBodyText(response.body), "end user not added yet").not.to.include(endUser)
          );
        });

        createGroup([endUser]).then((group) => {
          // turning on Create or Delete for a group that has the end user
          [tjdbGroupSelectors.createBox, tjdbGroupSelectors.deleteBox].forEach((box) => {
            openGroup(group.name, groupsSelector.permissionsLink);
            cy.get(box).should("not.be.checked").check({ force: true });
            cy.get(tjdbGroupSelectors.roleChangeModal).filter(":visible").should("contain.text", endUser);
            visible(tjdbGroupSelectors.roleChangeModalClose).click();
            expectGroupSaved(group.id, { create: false, delete: false });
          });

          // adding an Edit or Build with row to that group
          [tjdbGroupSelectors.modalEdit, tjdbGroupSelectors.modalBuildWith].forEach((level) => {
            openGranular(group.name);
            openAddTjdbModal();
            cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("row"));
            cy.get(level).check({ force: true });
            cy.intercept("POST", "**/granular-permissions/tooljet-db").as("addRow");
            visible(groupsSelector.confimButton).click();
            cy.wait("@addRow").its("response.statusCode").should("be.within", 400, 499);
            visible(tjdbGroupSelectors.roleErrorHeader).should("have.text", "Cannot add this permission to the group");
            visible(tjdbGroupSelectors.roleErrorMessage).should("contain.text", "change the following users role");
            visible(tjdbGroupSelectors.roleErrorUsers).should("contain.text", endUser);
            visible(tjdbGroupSelectors.roleErrorClose).click();
            expectGroupSaved(group.id, { rows: [] });
          });

          tjdbPermissionRequest("GET", `/v2/group-permissions/${group.id}/users`).then((response) =>
            expect(tjdbBodyText(response.body), "the end user is still in the group").to.include(endUser)
          );
          cy.apiGetGroupId("end-user").then((endUserGroupId) =>
            tjdbPermissionRequest("GET", `/v2/group-permissions/${endUserGroupId}/users`).then((response) =>
              expect(tjdbBodyText(response.body), "the user is still an end user").to.include(endUser)
            )
          );
        });
      });
    });
  });

  it("should change the member's access on the next request when a row is changed or deleted in the UI", () => {
    setupWorkspace().then((ws) => {
      createAppWithQueries([["q_t1", ws.t1.id]]).then((app) => {
        builderWithoutTjdbRights().then(({ email: builder, group }) => {
          grantTjdb(group.id, { tables: [ws.t1.id], level: "buildWith" });
          expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "buildWith" }] });

          loginAs(builder);
          openEditor(app);
          openQuery("q_t1");
          expectQueryLocked(false, { previewEnabled: true });

          loginAs();
          openGranular(group.name);
          openTjdbRowEdit();
          cy.get(tjdbGroupSelectors.modalEdit).check();
          confirmModal("PUT", "**/granular-permissions/tooljet-db/*", 200);
          expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "edit" }] });

          loginAs(builder);
          openDatabasePage();
          expectDatabasePage({ tables: [ws.t1.name], hidden: [ws.t2.name] });
          tjdbProxy("POST", ws.t1.id, ws.envs.development, { body: { name: "before" } }).its("status").should("eq", 201);

          loginAs();
          openGranular(group.name);
          openTjdbRowEdit();
          cy.intercept("DELETE", "**/granular-permissions/tooljet-db/*").as("deleteRow");
          visible(groupsSelector.deletePermissionIcon).click();
          cy.get(groupsSelector.yesButton).click();
          cy.wait("@deleteRow").its("response.statusCode").should("eq", 200);
          cy.get(tjdbGroupSelectors.tjdbRow).should("not.exist");
          expectGroupSaved(group.id, { rows: [] });

          loginAs(builder);
          tjdbProxy("POST", ws.t1.id, ws.envs.development, { body: { name: "after" } }).then((response) => {
            expect(response.status).to.eq(403);
            expect(JSON.stringify(response.body)).to.include(tjdbPermissionMessages.noAccess);
          });
          openEditor(app);
          openQuery("q_t1");
          expectQueryLocked(true);
        });
      });
    });
  });

  it("should copy the ToolJet Database row on duplicate only when its box is ticked", () => {
    setupWorkspace().then((ws) => {
      createGroup().then((source) => {
        const copyName = `${source.name}_copy`;
        grantTjdb(source.id, { tables: [ws.t1.id], level: "edit", restrict: true });
        expectGroupSaved(source.id, { rows: [{ tables: [ws.t1.id], level: "edit", restrict: true }] });

        const setBox = (selector, on) =>
          cy.get(selector).then(($box) => {
            if ($box.is(":checked") !== on) cy.wrap($box).click();
          });
        const duplicateFromDialog = ({ tjdbBox, dataSourcesBox }) => {
          cy.then(() => cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}`));
          navigateToManageGroups();
          openGroupThreeDotMenu(source.name);
          cy.get(groupsSelector.duplicateOption).click();
          cy.get(tjdbGroupSelectors.duplicateTjdbLabel).should("have.text", "ToolJet Database");
          cy.get(tjdbGroupSelectors.duplicateTjdbBox).should("be.checked");
          setBox(tjdbGroupSelectors.duplicateTjdbBox, tjdbBox);
          setBox(tjdbGroupSelectors.duplicateDataSourcesBox, dataSourcesBox);
          cy.intercept("POST", "**/api/v2/group-permissions/*/duplicate").as("duplicate");
          visible(groupsSelector.confimButton).click();
          return cy.wait("@duplicate").then((call) => {
            expect(call.response.statusCode, "duplicate").to.be.oneOf([200, 201]);
            return call.request.body;
          });
        };
        const deleteCopy = (copyId) =>
          tjdbPermissionRequest("DELETE", `/v2/group-permissions/${copyId}`).its("status").should("be.oneOf", [200, 204]);

        duplicateFromDialog({ tjdbBox: false, dataSourcesBox: true }).then((sent) => {
          expect(sent.addTooljetDb, "ToolJet Database box sent unticked").to.eq(false);
          groupByName(copyName).then((copy) => {
            expectGroupSaved(copy.id, { rows: [] });
            deleteCopy(copy.id);
          });
        });

        duplicateFromDialog({ tjdbBox: true, dataSourcesBox: false }).then((sent) => {
          expect(sent.addTooljetDb, "ToolJet Database box sent ticked").to.eq(true);
          expect(sent.addDataSource, "data sources box sent unticked").to.eq(false);
          groupByName(copyName).then((copy) => {
            expectGroupSaved(copy.id, { rows: [{ tables: [ws.t1.id], level: "edit", restrict: true }] });
            openGranular(copyName);
            cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ws.t1.name);
            cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked");
            deleteCopy(copy.id);
          });
        });

        // an older client sends no ToolJet Database flag; the row is copied
        tjdbPermissionRequest("POST", `/v2/group-permissions/${source.id}/duplicate`, {
          addPermission: true,
          addApps: true,
          addUsers: false,
          addDataSource: true,
        }).then((response) => {
          expect(response.status).to.be.oneOf([200, 201]);
          expectGroupSaved(response.body.id, { rows: [{ tables: [ws.t1.id], level: "edit", restrict: true }] });
        });
      });
    });
  });

  it("should drop a table deleted on the Database page from every group row and give a re-created table nothing", () => {
    setupWorkspace().then((ws) => {
      builderWithoutTjdbRights().then(({ email: builder, group: multi }) => {
        grantTjdb(multi.id, { tables: [ws.t1.id, ws.t2.id], level: "edit" });
        expectGroupSaved(multi.id, { rows: [{ tables: [ws.t1.id, ws.t2.id], level: "edit" }] });
        createGroup().then((single) => {
          grantTjdb(single.id, { tables: [ws.t2.id], level: "none", restrict: true });
          expectGroupSaved(single.id, { rows: [{ tables: [ws.t2.id], level: "none", restrict: true }] });

          openGranular(multi.name);
          cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ws.t2.name);
          openAddTjdbModal();
          cy.get(groupsSelector.customRadio).check();
          cy.contains("Select tables..").click({ force: true });
          cy.focused().type("zz_no_such_table");
          cy.contains("No tables found").should("be.visible");

          openDatabasePage();
          deleteTableFromUi(ws.t2.name);

          openGranular(multi.name);
          cy.get(tjdbGroupSelectors.tjdbRow)
            .should("contain.text", ws.t1.name)
            .and("not.contain.text", ws.t2.name)
            .invoke("text")
            .then((text) => expect(text.split(/\s+/), "no '-' placeholder in the row").not.to.include("-"));
          expectGroupSaved(multi.id, { rows: [{ tables: [ws.t1.id], level: "edit" }] });
          openGranular(single.name);
          cy.get(tjdbGroupSelectors.tjdbRow).should("not.exist");
          expectGroupSaved(single.id, { rows: [] });
          tjdbPermissionRequest("GET", addableTablesPath).then((response) => {
            const names = response.body.map((table) => table.name);
            expect(names).to.include(ws.t1.name);
            expect(names).not.to.include(ws.t2.name);
          });

          // a new table with the deleted table's name inherits no pick
          apiCreateTable(ws.t2.name).then((recreatedId) => {
            expectGroupSaved(multi.id, { rows: [{ tables: [ws.t1.id], level: "edit" }] });
            loginAs(builder);
            tjdbProxy("POST", recreatedId, ws.envs.development, { body: { name: "inherited" } })
              .its("status")
              .should("eq", 403);
          });
        });
      });
    });
  });

  it("should refuse a blank row name and a Custom row with no tables in the UI and the API", () => {
    setupWorkspace().then((ws) => {
      createGroup().then((group) => {
        openGranular(group.name);
        openAddTjdbModal();
        visible(groupsSelector.permissionNameInput).clear();
        visible(groupsSelector.confimButton).should("be.disabled");
        // a name of spaces passes the modal; the server refuses it and the message reaches the user
        visible(groupsSelector.permissionNameInput).type("   ");
        cy.intercept("POST", "**/granular-permissions/tooljet-db").as("addRow");
        visible(groupsSelector.confimButton).should("be.enabled").click();
        cy.wait("@addRow").then((call) => {
          expect(call.response.statusCode).to.be.within(400, 499);
          const message = [].concat(call.response.body.message).join(" ");
          expect(message, "readable message").not.to.be.empty;
          cy.contains(message).should("be.visible");
        });
        addTjdbRow(group.id, { name: "   ", tables: "all" }).then((response) => {
          expect(response.status).to.be.within(400, 499);
          expect([].concat(response.body.message).join(" "), "readable message").not.to.be.empty;
        });

        openGranular(group.name);
        openAddTjdbModal();
        cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("row"));
        cy.get(groupsSelector.customRadio).check();
        visible(groupsSelector.confimButton).should("be.disabled");
        addTjdbRow(group.id, { tables: [], level: "edit" }).then((response) =>
          expectRefusedWith(response, tjdbPermissionMessages.noTables, "create Custom with no tables")
        );
        expectGroupSaved(group.id, { rows: [] });

        grantTjdb(group.id, { tables: [ws.t1.id], level: "edit" });
        tjdbRowsOfGroup(group.id).then((rows) => {
          const pick = rows[0].tooljetDbTablesGroupPermission.groupTooljetDbTables[0];
          updateTjdbRow(rows[0].id, {
            isAll: false,
            actions: { canEdit: true, canUse: false, canRunQuery: true },
            resourcesToAdd: [],
            resourcesToDelete: [{ id: pick.id, tableId: ws.t1.id }],
          }).then((response) => expectRefusedWith(response, tjdbPermissionMessages.noTables, "remove the last table"));
        });
        grantTjdb(group.id, { tables: "all", level: "edit" });
        tjdbRowsOfGroup(group.id).then((rows) =>
          updateTjdbRow(rows.find((row) => row.isAll).id, {
            isAll: false,
            actions: { canEdit: true, canUse: false, canRunQuery: true },
            resourcesToAdd: [],
            resourcesToDelete: [],
          }).then((response) =>
            expectRefusedWith(response, tjdbPermissionMessages.noTables, "All tables to Custom with no tables")
          )
        );
        expectGroupSaved(group.id, {
          rows: [
            { tables: [ws.t1.id], level: "edit" },
            { tables: "all", level: "edit" },
          ],
        });
      });
    });
  });

  it("should refuse an end-user group admin and non-admins on ToolJet Database group permissions", () => {
    setupWorkspace().then((ws) => {
      inviteUser("end-user").then((endUser) => {
        inviteUser("builder").then((builder) => {
          createGroup([endUser]).then((group) => {
            grantTjdb(group.id, { tables: [ws.t1.id], level: "none", restrict: true });
            apiAssignGroupAdmin(group.id, endUser);
            tjdbRowsOfGroup(group.id).then((rows) => {
              const row = rows[0];

              loginAs(endUser);
              cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}/workspace-settings/groups`);
              cy.intercept("GET", "**/api/v2/group-permissions/*/granular-permissions").as("granular");
              cy.get(groupsSelector.groupLink(group.name)).click();
              cy.get(groupsSelector.granularLink).click();
              cy.wait("@granular");
              visible(groupsSelector.addPermissionButton).should("be.disabled");

              const calls = [
                ["GET", addableTablesPath],
                ["PUT", `/v2/group-permissions/${group.id}`, { tjdbCreate: true, tjdbDelete: true }],
                [
                  "POST",
                  `/v2/group-permissions/${group.id}/granular-permissions/tooljet-db`,
                  {
                    name: tjdbEntityName("row"),
                    groupId: group.id,
                    isAll: true,
                    type: "tooljet_db_table",
                    createResourcePermissionObject: { action: { canEdit: false, canUse: false, canRunQuery: false }, resourcesToAdd: [] },
                  },
                ],
                [
                  "PUT",
                  `/v2/group-permissions/granular-permissions/tooljet-db/${row.id}`,
                  { isAll: true, actions: { canEdit: true, canUse: false, canRunQuery: true } },
                ],
                ["DELETE", `/v2/group-permissions/granular-permissions/tooljet-db/${row.id}`],
                [
                  "POST",
                  `/v2/group-permissions/${group.id}/duplicate`,
                  { addPermission: true, addApps: true, addUsers: false, addDataSource: true, addTooljetDb: true },
                ],
              ];
              [endUser, builder].forEach((who) => {
                loginAs(who);
                calls.forEach(([method, path, body]) =>
                  tjdbPermissionRequest(method, path, body).then((response) =>
                    expect(response.status, `${method} ${path} as a non-admin`).to.eq(403)
                  )
                );
              });

              loginAs();
              groupFlags(group.id).then((flags) => {
                expect(flags.tjdbCreate, "Create unchanged").to.eq(false);
                expect(flags.tjdbDelete, "Delete unchanged").to.eq(false);
              });
              expectGroupSaved(group.id, { rows: [{ tables: [ws.t1.id], level: "none", restrict: true }] });
              tjdbRowsOfGroup(group.id).then((saved) => expect(saved, "no extra row").to.have.length(1));
              tjdbPermissionRequest("GET", "/v2/group-permissions").then((response) =>
                expect(
                  response.body.groupPermissions.filter((candidate) => candidate.name.startsWith(`${group.name}_copy`)),
                  "no copy"
                ).to.have.length(0)
              );
            });
          });
        });
      });
    });
  });
});
