import { groupsSelector } from "Selectors/platform/manageGroups";
import { navigateToManageGroups } from "Support/utils/common";
import { apiAssignGroupAdmin } from "Support/utils/platform/groupAdmin";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  createTjdbGroup,
  listGranularRows,
  loginToTjdbWorkspace,
  narrowBuilderTjdbRow,
  onboardTjdbUser,
  restoreBuilderTjdbRow,
  setupTjdbPermissionTables,
  tjdbEntityName,
  tjdbPermissionMessages,
  tjdbPermissionRequest,
  tjdbProxy,
  tjdbRowsOf,
  tjdbTableName,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiCreateTable,
  apiDropTables,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

// source: frontend/src/modules/WorkspaceSettings/pages/Groups (ToolJet Database row and workspace permission boxes)
const tjdbGroupSelectors = {
  addTjdbButton: '[data-cy="add-tooljet_db_table-button"]',
  tjdbRow: '[data-cy="tjdb-granular-access"]',
  tjdbRowEdit: '[data-cy="tjdb-edit-radio"]',
  tjdbRowEditHelper: '[data-cy="tjdb-edit-helper-text"]',
  tjdbRowBuildWithHelper: '[data-cy="tjdb-build-with-helper-text"]',
  tjdbRowRestrict: '[data-cy="tjdb-restrict-query-run-checkbox"]',
  tjdbRowEditButton: '[data-cy="edit-tjdb-granular-access"]',
  modalEdit: '[data-cy="edit-permission-radio"]',
  modalBuildWith: '[data-cy="build-with-tjdb-radio"]',
  modalRestrict: '[data-cy="restrict-query-run-checkbox"]',
  modalCancel: '[data-cy="cancel-button"]',
  configurePermissionRadio: '[data-cy="configure-permission-radio"]',
  createBox: '[data-cy="tjdb-create-checkbox"]',
  createLabel: '[data-cy="tjdb-create-label"]',
  createHelper: '[data-cy="tjdb-create-helper-text"]',
  deleteBox: '[data-cy="tjdb-delete-checkbox"]',
  deleteLabel: '[data-cy="tjdb-delete-label"]',
  deleteHelper: '[data-cy="tjdb-delete-helper-text"]',
  dataSourceRow: '[data-cy="datasource-granular-access"]',
  dataSourceConfigure: '[data-cy="datasource-configure-radio"]',
  dataSourceConfigureHelper: '[data-cy="datasource-configure-helper-text"]',
  roleChangeModal: ".role-change-modal-content",
  userOptionCheckbox: '.select-search__row .item-renderer [type="checkbox"]',
};

// three copies of the permission modal are mounted; only one is visible
const visibleModalTitle = () => cy.get(groupsSelector.addEditPermissionModalTitle).filter(":visible").first();
const visibleConfirm = () => cy.get(groupsSelector.confimButton).filter(":visible").first();
const visibleAddPermission = () => cy.get(groupsSelector.addPermissionButton).filter(":visible").first();
const visibleAddTjdb = () => cy.get(tjdbGroupSelectors.addTjdbButton).filter(":visible").first();
const visibleCancel = () => cy.get(tjdbGroupSelectors.modalCancel).filter(":visible").first();

describe("Groups — ToolJet Database permissions", () => {
  let ctx;

  const openGroup = (groupName, tabSelector) => {
    cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}`);
    navigateToManageGroups();
    cy.get(groupsSelector.groupLink(groupName)).click();
    cy.get(tabSelector).click();
  };

  const openGranular = (groupName) => {
    cy.intercept("GET", "**/api/v2/group-permissions/*/granular-permissions").as("granular");
    openGroup(groupName, groupsSelector.granularLink);
    cy.wait("@granular");
  };

  beforeEach(() => {
    setupTjdbPermissionTables().then((setup) => (ctx = setup));
    cy.skipWalkthrough();
  });

  afterEach(() => {
    restoreBuilderTjdbRow();
    cy.then(() => ctx && apiDropTables([ctx.t1.name, ctx.t2.name]));
    archiveTjdbPermissionWorkspace();
  });

  it("should show separate Create and Delete boxes and save Create off without touching Delete", () => {
    cy.intercept("PUT", "**/api/v2/group-permissions/*").as("saveGroup");
    openGroup("builder", groupsSelector.permissionsLink);
    cy.get(tjdbGroupSelectors.createLabel).should("have.text", "Create");
    cy.get(tjdbGroupSelectors.createHelper).should("contain.text", "Create tables in this workspace");
    cy.get(tjdbGroupSelectors.deleteLabel).should("have.text", "Delete");
    cy.get(tjdbGroupSelectors.deleteHelper).should("contain.text", "Delete any table in this workspace");
    cy.get(tjdbGroupSelectors.createBox).should("be.checked").uncheck();
    cy.wait("@saveGroup").its("response.statusCode").should("eq", 200);
    openGroup("builder", groupsSelector.permissionsLink);
    cy.get(tjdbGroupSelectors.createBox).should("not.be.checked");
    cy.get(tjdbGroupSelectors.deleteBox).should("be.checked");
    tjdbPermissionRequest("GET", "/v2/group-permissions").then((response) => {
      const builder = response.body.groupPermissions.find((group) => group.name === "builder");
      expect(builder.tjdbCreate, "Create").to.eq(false);
      expect(builder.tjdbDelete, "Delete").to.eq(true);
      expect(builder.tjdbCRUD, "combined flag stays on while Delete is on").to.eq(true);
    });
    cy.apiUpdateGroupPermission("builder", { tjdbCreate: true, tjdbDelete: true });
  });

  it("should show the Builder ToolJet Database row as All tables with Edit and the Admin row read-only", () => {
    openGranular("builder");
    cy.get(tjdbGroupSelectors.tjdbRow).should("be.visible").and("contain.text", "All tables");
    cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked").and("be.enabled");
    cy.get(tjdbGroupSelectors.tjdbRowEditHelper).should("have.text", "Change tables, columns & rows");
    openGranular("admin");
    cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", "All tables");
    cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked").and("be.disabled");
    cy.get(tjdbGroupSelectors.tjdbRowRestrict).should("be.disabled");
  });

  it("should add a ToolJet Database permission for chosen tables to a custom group and keep nothing on cancel", () => {
    createTjdbGroup().then((group) => {
      listGranularRows(group.id).then((granular) =>
        expect(tjdbRowsOf(granular), "no ToolJet Database rights by default").to.have.length(0)
      );
      openGranular(group.name);

      visibleAddPermission().click();
      visibleAddTjdb().click();
      visibleModalTitle().should("have.text", "Add ToolJet Database permissions");
      visibleCancel().click();
      listGranularRows(group.id).then((granular) =>
        expect(tjdbRowsOf(granular), "cancel keeps nothing").to.have.length(0)
      );
      // the add-permission menu stays toggled open behind the closed modal, so start from a fresh page
      openGranular(group.name);

      visibleAddPermission().click();
      visibleAddTjdb().should("contain.text", "ToolJet Database").click();
      visibleModalTitle().should("have.text", "Add ToolJet Database permissions");
      cy.get(tjdbGroupSelectors.modalBuildWith).should("be.checked");
      cy.get(tjdbGroupSelectors.modalEdit).should("not.be.checked");
      cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("row"));
      cy.get(groupsSelector.customRadio).check();
      cy.contains("Select tables..").click({ force: true });
      cy.contains('[role="option"], .react-select__option, [class*="option"]', ctx.t1.name).click();
      // close the open table list, which covers the confirm button
      visibleModalTitle().click();
      cy.intercept("POST", "**/granular-permissions/tooljet-db").as("addRow");
      visibleConfirm().click();
      cy.wait("@addRow").its("response.statusCode").should("eq", 201);
      cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ctx.t1.name);
      cy.get(tjdbGroupSelectors.tjdbRowBuildWithHelper).should("have.text", "Use in apps & workflows");
      listGranularRows(group.id).then((granular) => {
        const rows = tjdbRowsOf(granular);
        expect(rows).to.have.length(1);
        expect(rows[0].isAll).to.eq(false);
        expect(rows[0].tooljetDbTablesGroupPermission.canUse).to.eq(true);
        expect(rows[0].tooljetDbTablesGroupPermission.canEdit).to.eq(false);
        expect(rows[0].tooljetDbTablesGroupPermission.groupTooljetDbTables.map((pick) => pick.tableId)).to.deep.eq([
          ctx.t1.id,
        ]);
      });
    });
  });

  it("should switch the row to Edit with Restrict and keep it after a reload", () => {
    createTjdbGroup().then((group) => {
      addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
      openGranular(group.name);
      cy.get(tjdbGroupSelectors.tjdbRow).trigger("mouseover");
      cy.get(tjdbGroupSelectors.tjdbRowEditButton).click();
      visibleModalTitle().should("have.text", "Edit ToolJet Database permissions");
      cy.get(tjdbGroupSelectors.modalEdit).check();
      cy.get(tjdbGroupSelectors.modalRestrict).check();
      cy.intercept("PUT", "**/granular-permissions/tooljet-db/*").as("updateRow");
      visibleConfirm().click();
      cy.wait("@updateRow").its("response.statusCode").should("eq", 200);
      openGranular(group.name);
      cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked");
      cy.get(tjdbGroupSelectors.tjdbRowRestrict).should("be.checked");
      listGranularRows(group.id).then((granular) => {
        const permission = tjdbRowsOf(granular)[0].tooljetDbTablesGroupPermission;
        expect(permission.canEdit).to.eq(true);
        expect(permission.canRunQuery).to.eq(false);
      });
    });
  });

  it("should allow only Restrict query run on the End-user group", () => {
    openGranular("end-user");
    visibleAddPermission().click();
    visibleAddTjdb().click();
    cy.get(tjdbGroupSelectors.modalEdit).should("be.disabled");
    cy.get(tjdbGroupSelectors.modalBuildWith).should("be.disabled");
    cy.get(tjdbGroupSelectors.modalRestrict).should("be.enabled");
    visibleCancel().click();
    cy.apiGetGroupId("end-user").then((endUserGroupId) => {
      addTjdbGranularRow(endUserGroupId, { canEdit: true, isAll: true }).its("status").should("eq", 400);
      addTjdbGranularRow(endUserGroupId, { canUse: true, isAll: true }).its("status").should("eq", 400);
      const name = tjdbEntityName("restrict");
      addTjdbGranularRow(endUserGroupId, { canRunQuery: false, isAll: true, name }).its("status").should("eq", 201);
      listGranularRows(endUserGroupId).then((granular) => {
        const row = tjdbRowsOf(granular).find((candidate) => candidate.name === name);
        expect(row, "Restrict-only row saved on the End-user group").to.exist;
        expect(row.tooljetDbTablesGroupPermission.canEdit).to.eq(false);
      });
    });
  });

  it("should ask to make an end user a builder when adding them to a group with Edit", () => {
    onboardTjdbUser("end-user").then((endUser) => {
      createTjdbGroup().then((group) => {
        addTjdbGranularRow(group.id, { canEdit: true, isAll: true }).its("status").should("eq", 201);
        openGroup(group.name, groupsSelector.usersLink);
        cy.clearAndType(groupsSelector.multiSelectSearchInput, endUser);
        cy.get(tjdbGroupSelectors.userOptionCheckbox).should("have.length", 1).check();
        cy.get(groupsSelector.addUserButton).should("be.enabled").click();
        cy.get(tjdbGroupSelectors.roleChangeModal)
          .filter(":visible")
          .should("contain.text", "Cannot add an end-user to this group")
          .and("contain.text", "change their user role")
          .and("contain.text", endUser);
        tjdbPermissionRequest("GET", `/v2/group-permissions/${group.id}/users`).then((response) => {
          expect(JSON.stringify(response.body), "end user not added yet").not.to.include(endUser);
        });
      });
    });
  });

  it("should remove a group row from the UI and drop the member's Edit on the next request", () => {
    onboardTjdbUser("builder").then((builder) => {
      narrowBuilderTjdbRow();
      createTjdbGroup([builder]).then((group) => {
        addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
        loginToTjdbWorkspace(builder);
        tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "before" } })
          .its("status")
          .should("eq", 201);
        loginToTjdbWorkspace();
        openGranular(group.name);
        cy.get(tjdbGroupSelectors.tjdbRow).trigger("mouseover");
        cy.get(tjdbGroupSelectors.tjdbRowEditButton).click();
        cy.intercept("DELETE", "**/granular-permissions/tooljet-db/*").as("deleteRow");
        cy.get(groupsSelector.deletePermissionIcon).filter(":visible").first().click();
        cy.get(groupsSelector.yesButton).click();
        cy.wait("@deleteRow").its("response.statusCode").should("eq", 200);
        cy.get(tjdbGroupSelectors.tjdbRow).should("not.exist");
        loginToTjdbWorkspace(builder);
        tjdbProxy("POST", ctx.t1.id, ctx.envs.development, { body: { name: "after" } }).then((response) => {
          expect(response.status).to.eq(403);
          expect(JSON.stringify(response.body)).to.include(tjdbPermissionMessages.noAccess);
        });
      });
    });
  });

  it("should list only live tables of this workspace, show no match, and drop a deleted pick", () => {
    createTjdbGroup().then((group) => {
      addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id, ctx.t2.id] })
        .its("status")
        .should("eq", 201);
      openGranular(group.name);
      cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ctx.t2.name);
      tooljetDatabaseRequest("DELETE", `/table/${ctx.t2.name}`).its("status").should("eq", 200);
      openGranular(group.name);
      cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ctx.t1.name).and("not.contain.text", ctx.t2.name);
      visibleAddPermission().click();
      visibleAddTjdb().click();
      cy.get(groupsSelector.customRadio).check();
      cy.contains("Select tables..").click({ force: true });
      cy.focused().type("zz_no_such_table");
      cy.contains("No tables found").should("be.visible");
      tjdbPermissionRequest("GET", "/v2/group-permissions/granular-permissions/addable-tooljet-db-tables").then(
        (response) => {
          const names = response.body.map((table) => table.name);
          expect(names).to.include(ctx.t1.name);
          expect(names).not.to.include(ctx.t2.name);
        }
      );
    });
  });

  it("should refuse table picks from another workspace and non-uuid ids in both directions", () => {
    const firstWorkspace = Cypress.env("tjdbPermissionWorkspace");
    const secondSlug = tjdbEntityName("ws2");
    let secondWorkspaceId;
    let secondTable;
    cy.apiCreateWorkspace(secondSlug, secondSlug).then((response) => {
      secondWorkspaceId = response.body.organization_id;
      cy.apiLogin(undefined, undefined, secondWorkspaceId);
      const name = tjdbTableName("w2");
      apiCreateTable(name).then((id) => (secondTable = { id, name }));
      createTjdbGroup().then((secondGroup) => {
        addTjdbGranularRow(secondGroup.id, { canUse: true, tableIds: [ctx.t1.id] }).then((addResponse) => {
          expect(addResponse.status).to.eq(400);
          expect(JSON.stringify(addResponse.body)).to.include(tjdbPermissionMessages.foreignTable);
        });
        listGranularRows(secondGroup.id).then((granular) => expect(tjdbRowsOf(granular)).to.have.length(0));
      });
    });
    cy.then(() => cy.apiLogin(undefined, undefined, firstWorkspace.id));
    createTjdbGroup().then((group) => {
      addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
      addTjdbGranularRow(group.id, { canUse: true, tableIds: [secondTable.id] }).its("status").should("eq", 400);
      addTjdbGranularRow(group.id, { canUse: true, tableIds: ["not-a-uuid"] }).its("status").should("eq", 400);
      listGranularRows(group.id).then((granular) => {
        const rows = tjdbRowsOf(granular);
        expect(rows, "only the valid row is saved").to.have.length(1);
        expect(rows[0].tooljetDbTablesGroupPermission.groupTooljetDbTables.map((pick) => pick.tableId)).to.deep.eq([
          ctx.t1.id,
        ]);
      });
    });
    cy.then(() => cy.apiLogin(undefined, undefined, secondWorkspaceId));
    cy.then(() => apiDropTables([secondTable.name]));
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(secondWorkspaceId));
    cy.then(() => loginToTjdbWorkspace());
  });

  it("should copy the ToolJet Database row when a group is duplicated", () => {
    createTjdbGroup().then((group) => {
      addTjdbGranularRow(group.id, { canEdit: true, canRunQuery: false, tableIds: [ctx.t1.id] })
        .its("status")
        .should("eq", 201);
      tjdbPermissionRequest("POST", `/v2/group-permissions/${group.id}/duplicate`, {
        addPermission: true,
        addApps: true,
        addUsers: false,
        addDataSource: true,
      }).then((response) => {
        expect(response.status).to.be.oneOf([200, 201]);
        const copyId = response.body.id;
        listGranularRows(copyId).then((granular) => {
          const permission = tjdbRowsOf(granular)[0].tooljetDbTablesGroupPermission;
          expect(permission.canEdit).to.eq(true);
          expect(permission.canRunQuery).to.eq(false);
          expect(permission.groupTooljetDbTables.map((pick) => pick.tableId)).to.deep.eq([ctx.t1.id]);
        });
        tjdbPermissionRequest("GET", "/v2/group-permissions").then((list) => {
          const copy = list.body.groupPermissions.find((candidate) => candidate.id === copyId);
          openGranular(copy.name);
          cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ctx.t1.name);
          cy.get(tjdbGroupSelectors.tjdbRowEdit).should("be.checked");
        });
      });
    });
  });

  it("should keep the data source granular row adding and saving with its own copy", () => {
    createTjdbGroup().then((group) => {
      openGranular(group.name);
      visibleAddPermission().click();
      cy.get(groupsSelector.addDatasourceButton).click();
      cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("ds"));
      cy.get(tjdbGroupSelectors.configurePermissionRadio).check();
      cy.intercept("POST", "**/granular-permissions/data-source").as("addDataSourceRow");
      visibleConfirm().click();
      cy.wait("@addDataSourceRow").its("response.statusCode").should("eq", 201);
      cy.get(tjdbGroupSelectors.dataSourceRow).should("be.visible");
      cy.get(tjdbGroupSelectors.dataSourceConfigure).should("be.checked");
      cy.get(tjdbGroupSelectors.dataSourceConfigureHelper).should("have.text", "Access & edit connection details");
      listGranularRows(group.id).then((granular) => {
        const dataSourceRow = (granular.granularPermissions || granular).find((row) => row.type === "data_source");
        expect(dataSourceRow.isAll).to.eq(true);
        expect(dataSourceRow.dataSourcesGroupPermission.canConfigure).to.eq(true);
      });
    });
  });

  it("should refuse an end-user group admin adding a ToolJet Database row", () => {
    onboardTjdbUser("end-user").then((endUser) => {
      createTjdbGroup([endUser]).then((group) => {
        apiAssignGroupAdmin(group.id, endUser);
        loginToTjdbWorkspace(endUser);
        addTjdbGranularRow(group.id, { canRunQuery: false, isAll: true }).its("status").should("eq", 403);
        loginToTjdbWorkspace();
        listGranularRows(group.id).then((granular) => expect(tjdbRowsOf(granular)).to.have.length(0));
      });
    });
  });

  it("should return the builder's ToolJet Database rights in the session payload", () => {
    onboardTjdbUser("builder").then((builder) => {
      narrowBuilderTjdbRow();
      createTjdbGroup([builder]).then((group) => {
        addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id], name: tjdbEntityName("edit") })
          .its("status")
          .should("eq", 201);
        addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t2.id], name: tjdbEntityName("use") })
          .its("status")
          .should("eq", 201);
      });
      loginToTjdbWorkspace(builder);
      tjdbPermissionRequest("GET", "/authorize").then((response) => {
        expect(response.status).to.eq(200);
        const permissions = response.body.tooljet_db_group_permissions;
        expect(permissions).to.have.all.keys("editable_tables_id", "is_all_editable", "usable_tables_id", "is_all_usable");
        expect(permissions.is_all_editable).to.eq(false);
        expect(permissions.editable_tables_id).to.deep.eq([ctx.t1.id]);
        expect(permissions.usable_tables_id).to.include(ctx.t2.id);
      });
    });
  });

  it("should reject a blank row name and an unknown group with a readable 4xx", () => {
    createTjdbGroup().then((group) => {
      addTjdbGranularRow(group.id, { name: "   ", isAll: true, canUse: true }).then((response) => {
        expect(response.status).to.be.within(400, 499);
        expect([].concat(response.body.message).join(" "), "readable message").not.to.be.empty;
      });
      addTjdbGranularRow("00000000-0000-4000-8000-000000000000", { isAll: true, canUse: true }).then((response) => {
        expect(response.status).to.be.within(400, 499);
        expect([].concat(response.body.message).join(" "), "readable message").not.to.be.empty;
      });
      listGranularRows(group.id).then((granular) => expect(tjdbRowsOf(granular)).to.have.length(0));
    });
  });
});
