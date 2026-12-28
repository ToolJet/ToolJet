import { groupsSelector } from "Selectors/platform/manageGroups";
import { tjdbGroupSelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { navigateToManageGroups } from "Support/utils/common";
import { openGroupThreeDotMenu } from "Support/utils/platform/customGroups";
import { apiAssignGroupAdmin } from "Support/utils/platform/groupAdmin";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  createTjdbGroup,
  listGranularRows,
  loginToTjdbWorkspace,
  narrowBuilderTjdbRow,
  onboardTjdbUser,
  openTjdbDatabasePage,
  restoreBuilderTjdbRow,
  setupTjdbPermissionTables,
  tjdbEntityName,
  tjdbPermissionMessages,
  tjdbPermissionRequest,
  tjdbProxy,
  tjdbRowsOf,
  tjdbTableName,
  updateTjdbGranularRow,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiCreateTable,
  apiDropTables,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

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
    // the group list shares one name tooltip that can stay over a neighbouring item; it is not what is under test
    cy.get(groupsSelector.groupLink(groupName)).click({ force: true });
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
      cy.contains(tjdbGroupSelectors.tablePickerOption, ctx.t1.name).click();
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

  it("should duplicate a group through the dialog with its own ToolJet Database box", () => {
    let source;
    let copyName;
    const copyIdOf = (name) =>
      tjdbPermissionRequest("GET", "/v2/group-permissions").then(
        (list) => list.body.groupPermissions.find((candidate) => candidate.name === name)?.id
      );
    const setBox = (selector, on) =>
      cy.get(selector).then(($box) => {
        if ($box.is(":checked") !== on) cy.wrap($box).click();
      });
    const duplicate = ({ tjdbBox, dataSourcesBox }) => {
      cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}`);
      navigateToManageGroups();
      openGroupThreeDotMenu(source.name);
      cy.get(groupsSelector.duplicateOption).click();
      cy.get(tjdbGroupSelectors.duplicateTjdbLabel).should("have.text", "ToolJet Database");
      cy.get(tjdbGroupSelectors.duplicateTjdbBox).should("be.checked");
      setBox(tjdbGroupSelectors.duplicateTjdbBox, tjdbBox);
      setBox(tjdbGroupSelectors.duplicateDataSourcesBox, dataSourcesBox);
      cy.intercept("POST", "**/api/v2/group-permissions/*/duplicate").as("duplicate");
      visibleConfirm().click();
      return cy.wait("@duplicate").then((call) => {
        expect(call.response.statusCode, "duplicate").to.be.oneOf([200, 201]);
        return call.request.body;
      });
    };
    createTjdbGroup().then((group) => {
      source = group;
      copyName = `${group.name}_copy`;
      addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
    });
    cy.then(() => duplicate({ tjdbBox: false, dataSourcesBox: true })).then((sent) => {
      expect(sent.addTooljetDb, "ToolJet Database box sent unticked").to.eq(false);
      copyIdOf(copyName).then((copyId) => {
        listGranularRows(copyId).then((granular) =>
          expect(tjdbRowsOf(granular), "no ToolJet Database row copied").to.have.length(0)
        );
        tjdbPermissionRequest("DELETE", `/v2/group-permissions/${copyId}`).its("status").should("be.oneOf", [200, 204]);
      });
    });
    cy.then(() => duplicate({ tjdbBox: true, dataSourcesBox: false })).then((sent) => {
      expect(sent.addTooljetDb, "ToolJet Database box sent ticked").to.eq(true);
      expect(sent.addDataSource, "data sources box sent unticked").to.eq(false);
      copyIdOf(copyName).then((copyId) => {
        listGranularRows(copyId).then((granular) => {
          const rows = tjdbRowsOf(granular);
          expect(rows, "ToolJet Database row copied").to.have.length(1);
          expect(rows[0].tooljetDbTablesGroupPermission.canEdit).to.eq(true);
          expect(rows[0].tooljetDbTablesGroupPermission.groupTooljetDbTables.map((pick) => pick.tableId)).to.deep.eq([
            ctx.t1.id,
          ]);
        });
        openGranular(copyName);
        cy.get(tjdbGroupSelectors.tjdbRow).should("contain.text", ctx.t1.name);
      });
    });
  });

  it("should drop a table deleted on the Database page from every group row and give a re-created table nothing", () => {
    let multi;
    let single;
    let builder;
    onboardTjdbUser("builder").then((email) => (builder = email));
    narrowBuilderTjdbRow();
    cy.then(() => createTjdbGroup([builder])).then((group) => (multi = group));
    cy.then(() => createTjdbGroup()).then((group) => (single = group));
    cy.then(() => {
      addTjdbGranularRow(multi.id, { canEdit: true, tableIds: [ctx.t1.id, ctx.t2.id] }).its("status").should("eq", 201);
      addTjdbGranularRow(single.id, { canRunQuery: false, tableIds: [ctx.t2.id] }).its("status").should("eq", 201);
    });
    openTjdbDatabasePage();
    cy.get(tjdb.tableItem(ctx.t2.name)).scrollIntoView().click();
    cy.get(tjdb.tableItem(ctx.t2.name)).trigger("mouseover");
    cy.get(tjdb.tableItem(ctx.t2.name)).find(tjdb.tableKebabIcon).click();
    cy.intercept("DELETE", "**/api/tooljet-db/organizations/*/table/*").as("deleteTable");
    cy.get(tjdb.deleteTableOption).click();
    cy.get(tjdb.deleteTableConfirm).click();
    cy.wait("@deleteTable").its("response.statusCode").should("eq", 200);
    cy.then(() => openGranular(multi.name));
    cy.get(tjdbGroupSelectors.tjdbRow)
      .should("contain.text", ctx.t1.name)
      .and("not.contain.text", ctx.t2.name)
      .invoke("text")
      .then((text) => expect(text.split(/\s+/), "no '-' placeholder in the row").not.to.include("-"));
    cy.then(() =>
      listGranularRows(multi.id).then((granular) => {
        const picks = tjdbRowsOf(granular)[0].tooljetDbTablesGroupPermission.groupTooljetDbTables;
        expect(picks.map((pick) => pick.tableId), "the other pick stays").to.deep.eq([ctx.t1.id]);
      })
    );
    cy.then(() =>
      listGranularRows(single.id).then((granular) =>
        expect(tjdbRowsOf(granular), "a row whose only table was deleted is removed").to.have.length(0)
      )
    );
    cy.then(() => openGranular(single.name));
    cy.get(tjdbGroupSelectors.tjdbRow).should("not.exist");
    // a new table with the deleted table's name inherits no pick
    cy.then(() => apiCreateTable(ctx.t2.name)).then((id) => (ctx.t2.id = id));
    cy.then(() =>
      listGranularRows(multi.id).then((granular) =>
        expect(
          tjdbRowsOf(granular)[0].tooljetDbTablesGroupPermission.groupTooljetDbTables.map((pick) => pick.tableId),
          "re-created table is not picked"
        ).to.deep.eq([ctx.t1.id])
      )
    );
    cy.then(() => loginToTjdbWorkspace(builder));
    cy.then(() =>
      tjdbProxy("POST", ctx.t2.id, ctx.envs.development, { body: { name: "inherited" } }).its("status").should("eq", 403)
    );
    cy.then(() => loginToTjdbWorkspace());
  });

  it("should refuse a Custom ToolJet Database row with no tables in the UI and the API", () => {
    const expectNoTables = (response, what) => {
      expect(response.status, what).to.eq(400);
      expect(JSON.stringify(response.body)).to.include(tjdbPermissionMessages.noTables);
    };
    createTjdbGroup().then((group) => {
      openGranular(group.name);
      visibleAddPermission().click();
      visibleAddTjdb().click();
      cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("row"));
      cy.get(groupsSelector.customRadio).check();
      visibleConfirm().should("be.disabled");
      addTjdbGranularRow(group.id, { canEdit: true, tableIds: [] }).then((response) =>
        expectNoTables(response, "create Custom with no tables")
      );
      listGranularRows(group.id).then((granular) => expect(tjdbRowsOf(granular), "nothing saved").to.have.length(0));
      addTjdbGranularRow(group.id, { canEdit: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201);
      listGranularRows(group.id).then((granular) => {
        const row = tjdbRowsOf(granular)[0];
        const pickId = row.tooljetDbTablesGroupPermission.groupTooljetDbTables[0].id;
        updateTjdbGranularRow(row.id, {
          isAll: false,
          actions: { canEdit: true, canUse: false, canRunQuery: true },
          resourcesToAdd: [],
          resourcesToDelete: [{ id: pickId, tableId: ctx.t1.id }],
        }).then((response) => expectNoTables(response, "remove the last table"));
      });
      addTjdbGranularRow(group.id, { isAll: true, canEdit: true, name: tjdbEntityName("all") })
        .its("status")
        .should("eq", 201);
      listGranularRows(group.id).then((granular) => {
        const allRow = tjdbRowsOf(granular).find((row) => row.isAll);
        updateTjdbGranularRow(allRow.id, {
          isAll: false,
          actions: { canEdit: true, canUse: false, canRunQuery: true },
          resourcesToAdd: [],
          resourcesToDelete: [],
        }).then((response) => expectNoTables(response, "All tables to Custom with no tables"));
      });
      listGranularRows(group.id).then((granular) => {
        const rows = tjdbRowsOf(granular);
        expect(rows, "two rows").to.have.length(2);
        expect(rows.filter((row) => row.isAll), "the All row stays All").to.have.length(1);
        expect(
          rows.find((row) => !row.isAll).tooljetDbTablesGroupPermission.groupTooljetDbTables,
          "the Custom row keeps its table"
        ).to.have.length(1);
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
        cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}/workspace-settings/groups`);
        cy.intercept("GET", "**/api/v2/group-permissions/*/granular-permissions").as("granular");
        cy.get(groupsSelector.groupLink(group.name)).click();
        cy.get(groupsSelector.granularLink).click();
        cy.wait("@granular");
        visibleAddPermission().should("be.disabled");
        addTjdbGranularRow(group.id, { canRunQuery: false, isAll: true }).its("status").should("eq", 403);
        loginToTjdbWorkspace();
        listGranularRows(group.id).then((granular) => expect(tjdbRowsOf(granular)).to.have.length(0));
      });
    });
  });

  it("should reject a blank row name and an unknown group with a readable 4xx", () => {
    createTjdbGroup().then((group) => {
      openGranular(group.name);
      visibleAddPermission().click();
      visibleAddTjdb().click();
      visibleModalTitle().should("have.text", "Add ToolJet Database permissions");
      cy.get(groupsSelector.permissionNameInput).filter(":visible").first().clear();
      visibleConfirm().should("be.disabled");
      // a name of spaces passes the modal; the server refuses it and the message reaches the user
      cy.get(groupsSelector.permissionNameInput).filter(":visible").first().type("   ");
      cy.intercept("POST", "**/granular-permissions/tooljet-db").as("addRow");
      visibleConfirm().should("be.enabled").click();
      cy.wait("@addRow").then((call) => {
        expect(call.response.statusCode).to.be.within(400, 499);
        const message = [].concat(call.response.body.message).join(" ");
        expect(message, "readable message").not.to.be.empty;
        cy.contains(message).should("be.visible");
      });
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
