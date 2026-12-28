import { groupsSelector } from "Selectors/platform/manageGroups";
import { tjdbGroupSelectors, tjdbPageSelectors } from "Selectors/platform/tooljetDatabasePermissions";
import { tooljetDatabaseSelectors as tjdb } from "Selectors/tooljetDatabase/tooljetDatabase";
import { navigateToManageGroups } from "Support/utils/common";
import {
  addTjdbGranularRow,
  archiveTjdbPermissionWorkspace,
  createTjdbGroup,
  deleteTjdbGranularRow,
  listGranularRows,
  loginToTjdbWorkspace,
  narrowBuilderTjdbRow,
  onboardTjdbUser,
  openTjdbDatabasePage,
  restoreBuilderTjdbRow,
  setupTjdbPermissionTables,
  tjdbBodyText,
  tjdbEntityName,
  tjdbPermissionRequest,
  tjdbProxy,
  tjdbRowsOf,
  tjdbTableName,
  updateTjdbGranularRow,
} from "Support/utils/platform/tooljetDatabasePermissions";
import {
  apiColumnNames,
  apiCreateTable,
  apiDropTables,
  apiPromote,
  apiRawSqlMigration,
  apiRepairBaseline,
  apiSeedSql,
  apiSelectRows,
  getEnvironmentIds,
  plainColumn,
  primaryKeyColumn,
  tooljetDatabaseRequest,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

// three copies of the permission modal are mounted; only one is visible
const visibleConfirm = () => cy.get(groupsSelector.confimButton).filter(":visible").first();
const visibleAddPermission = () => cy.get(groupsSelector.addPermissionButton).filter(":visible").first();
const visibleAddTjdb = () => cy.get(tjdbGroupSelectors.addTjdbButton).filter(":visible").first();
const visibleRoleChange = () => cy.get(tjdbGroupSelectors.roleChangeModal).filter(":visible");

describe("ToolJet Database — side routes, role prompts and group permission API", () => {
  let ctx;
  let tables;

  const openGroup = (groupName, tabSelector) => {
    cy.intercept("GET", "**/api/v2/group-permissions/*/granular-permissions").as("granular");
    cy.visit(`/${Cypress.env("tjdbPermissionWorkspace").slug}`);
    navigateToManageGroups();
    // the group list shares one name tooltip that can stay over a neighbouring item; it is not what is under test
    cy.get(groupsSelector.groupLink(groupName)).click({ force: true });
    cy.get(tabSelector).click();
    // the granular tab answers its Add permission menu only once its rows have loaded
    if (tabSelector === groupsSelector.granularLink) cy.wait("@granular");
  };

  const groupFlags = (groupId) =>
    tjdbPermissionRequest("GET", "/v2/group-permissions").then(
      (response) => response.body.groupPermissions.find((group) => group.id === groupId)
    );

  const builderWithEditOn = (tableIds) => {
    let builder;
    onboardTjdbUser("builder").then((email) => (builder = email));
    narrowBuilderTjdbRow();
    cy.apiUpdateGroupPermission("builder", { tjdbCreate: false, tjdbDelete: false });
    cy.then(() => createTjdbGroup([builder])).then((group) =>
      addTjdbGranularRow(group.id, { canEdit: true, tableIds }).its("status").should("eq", 201)
    );
    return cy.then(() => builder);
  };

  // a second workspace with one seeded table; the admin is logged back into the first workspace
  const secondWorkspaceWithTable = () => {
    const first = Cypress.env("tjdbPermissionWorkspace");
    const slug = tjdbEntityName("ws2");
    const second = { table: { name: tjdbTableName("w2") } };
    cy.apiLogin();
    cy.apiCreateWorkspace(slug, slug).then((response) => (second.id = response.body.organization_id));
    cy.then(() => cy.apiLogin(undefined, undefined, second.id));
    getEnvironmentIds().then((envs) => (second.envs = envs));
    cy.then(() => apiCreateTable(second.table.name)).then((id) => (second.table.id = id));
    cy.then(() =>
      apiSeedSql(second.table.id, "INSERT INTO {{self}} (name) VALUES ('w2-row')", second.envs.development)
        .its("status")
        .should("eq", 201)
    );
    cy.then(() => cy.apiLogin(undefined, undefined, first.id));
    return cy.wrap(second);
  };

  const removeSecondWorkspace = (second) => {
    cy.then(() => cy.apiLogin(undefined, undefined, second.id));
    cy.then(() => apiDropTables([second.table.name]));
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(second.id));
    cy.then(() => loginToTjdbWorkspace());
  };

  const expectSecondTableUntouched = (second) => {
    cy.then(() => cy.apiLogin(undefined, undefined, second.id));
    cy.then(() => apiColumnNames(second.table.name, second.envs.development)).then((columns) =>
      expect(columns, "second workspace table keeps its columns").to.deep.eq(["id", "name"])
    );
    cy.then(() => apiSelectRows(second.table.id, second.envs.development)).then((rows) =>
      expect(rows.map((row) => row.name), "second workspace table keeps its rows").to.deep.eq(["w2-row"])
    );
    cy.then(() => loginToTjdbWorkspace());
  };

  beforeEach(() => {
    setupTjdbPermissionTables(["one", "two"]).then((setup) => {
      ctx = setup;
      tables = [setup.t1.name, setup.t2.name];
    });
    cy.skipWalkthrough();
  });

  afterEach(() => {
    restoreBuilderTjdbRow();
    cy.then(
      () =>
        Cypress.env("tjdbPermissionWorkspace") &&
        cy.apiUpdateGroupPermission("builder", { tjdbCreate: true, tjdbDelete: true })
    );
    cy.then(() => apiDropTables(tables || []));
    archiveTjdbPermissionWorkspace();
  });

  it("should let a builder with Edit delete rows but not the table without Delete", () => {
    cy.then(() =>
      apiSeedSql(ctx.t1.id, "INSERT INTO {{self}} (name) VALUES ('second')", ctx.envs.development)
        .its("status")
        .should("eq", 201)
    );
    builderWithEditOn([ctx.t1.id]).then((builder) => {
      loginToTjdbWorkspace(builder);
      openTjdbDatabasePage();
      cy.get(tjdb.tableItem(ctx.t1.name)).click();
      cy.get(tjdb.columnHeader("id")).should("be.visible");
      [1, 2].forEach((rowId) =>
        cy.get(tjdb.rowOf(rowId)).closest("tr").find(tjdbPageSelectors.rowCheckbox).first().check({ force: true })
      );
      cy.intercept("DELETE", "**/api/tooljet-db/proxy/**").as("deleteRows");
      cy.get(tjdb.deleteRowsButton).click();
      cy.get(tjdbPageSelectors.deleteRowsModal).contains("button", "Delete").click();
      cy.wait("@deleteRows").its("response.statusCode").should("be.oneOf", [200, 204]);
      cy.reload();
      cy.get(tjdb.tableItem(ctx.t1.name)).click();
      cy.get(tjdb.noRecordsText).should("be.visible");
      cy.get(tjdb.tableItem(ctx.t1.name)).trigger("mouseover");
      cy.get(tjdb.tableItem(ctx.t1.name)).find(tjdb.tableKebabIcon).click();
      cy.get(tjdb.deleteTableOption).should("have.class", "tj-text-muted").click();
      cy.get(tjdb.deleteTableModal).should("not.exist");
      tooljetDatabaseRequest("DELETE", `/table/${ctx.t1.name}`).its("status").should("eq", 403);
      loginToTjdbWorkspace();
      apiSelectRows(ctx.t1.id, ctx.envs.development).then((rows) => expect(rows, "rows deleted").to.have.length(0));
      tooljetDatabaseRequest("GET", "/tables").then((response) =>
        expect(response.body.result.map((table) => table.table_name), "table kept").to.include(ctx.t1.name)
      );
    });
  });

  it("should refuse seed data that names another table", () => {
    builderWithEditOn([ctx.t1.id]).then((builder) => {
      loginToTjdbWorkspace(builder);
      apiSeedSql(ctx.t1.id, `INSERT INTO {{table.${ctx.t2.name}}} (name) VALUES ('seeded-across')`, ctx.envs.development).then(
        (response) => expect(response.status, tjdbBodyText(response.body).slice(0, 200)).to.be.within(400, 499)
      );
      apiSeedSql(ctx.t1.id, `DELETE FROM {{table.${ctx.t2.name}}}`, ctx.envs.development).then((response) =>
        expect(response.status, tjdbBodyText(response.body).slice(0, 200)).to.be.within(400, 499)
      );
      // control: a row into the table itself
      apiSeedSql(ctx.t1.id, "INSERT INTO {{self}} (name) VALUES ('self-row')", ctx.envs.development)
        .its("status")
        .should("eq", 201);
      loginToTjdbWorkspace();
      apiSelectRows(ctx.t2.id, ctx.envs.development).then((rows) =>
        expect(rows.map((row) => row.name), "the other table is unchanged").to.deep.eq(["two"])
      );
    });
  });

  it("should refuse a migration or a foreign key that names another workspace's table", () => {
    let second;
    secondWorkspaceWithTable().then((created) => (second = created));
    builderWithEditOn([ctx.t1.id]).then((builder) => loginToTjdbWorkspace(builder));
    cy.then(() =>
      apiRawSqlMigration(ctx.t1.id, `ALTER TABLE "{{table.${second.table.name}}}" ADD COLUMN x integer`, "cross workspace").then(
        (response) => expect(response.status, tjdbBodyText(response.body).slice(0, 200)).to.be.within(400, 499)
      )
    );
    cy.then(() =>
      apiRawSqlMigration(ctx.t1.id, `DELETE FROM "{{table.${second.table.id}}}"`, "cross workspace id").then((response) =>
        expect(response.status, tjdbBodyText(response.body).slice(0, 200)).to.be.within(400, 499)
      )
    );
    // the admin can create tables, so only the foreign reference can refuse this one
    const child = tjdbTableName("fk");
    cy.then(() => loginToTjdbWorkspace());
    cy.then(() =>
      tooljetDatabaseRequest("POST", "/table", {
        table_name: child,
        columns: [primaryKeyColumn, plainColumn("parent_id", "integer")],
        foreign_keys: [
          {
            column_names: ["parent_id"],
            referenced_table_name: second.table.name,
            referenced_column_names: ["id"],
            on_delete: "NO ACTION",
            on_update: "NO ACTION",
          },
        ],
      }).then((response) => {
        expect(response.status, tjdbBodyText(response.body).slice(0, 200)).to.be.within(400, 499);
        if (response.status === 201) tables.unshift(child);
      })
    );
    cy.then(() => expectSecondTableUntouched(second));
    cy.then(() => removeSecondWorkspace(second));
  });

  it("should give foreign, random and wrong-environment table ids no effect on proxy, seed, promote and repair", () => {
    let second;
    const randomId = "7d3f1a2b-4c5d-4e6f-8a9b-0c1d2e3f4a5b";
    secondWorkspaceWithTable().then((created) => (second = created));
    builderWithEditOn([ctx.t1.id]).then((builder) => {
      loginToTjdbWorkspace(builder);
      cy.then(() =>
        [second.table.id, randomId].forEach((tableId) => {
          tjdbProxy("GET", tableId, ctx.envs.development).then((response) => {
            expect(response.status, `proxy read ${tableId}`).to.be.within(400, 499);
            expect(tjdbBodyText(response.body)).not.to.include("w2-row").and.not.include(second.table.name);
          });
          tjdbProxy("POST", tableId, ctx.envs.development, { body: { name: "foreign-insert" } })
            .its("status")
            .should("be.within", 400, 499);
          apiSeedSql(tableId, "INSERT INTO {{self}} (name) VALUES ('foreign-seed')", ctx.envs.development)
            .its("status")
            .should("be.within", 400, 499);
          apiPromote(tableId, ctx.envs.development).its("status").should("be.within", 400, 499);
          apiRepairBaseline(tableId).its("status").should("be.within", 400, 499);
        })
      );
      // the builder's own table with the other workspace's environment
      cy.then(() =>
        tjdbProxy("POST", ctx.t1.id, second.envs.development, { body: { name: "wrong-env" } }).then((response) =>
          expect(response.status, tjdbBodyText(response.body).slice(0, 200)).to.be.within(400, 499)
        )
      );
      loginToTjdbWorkspace();
      apiSelectRows(ctx.t1.id, ctx.envs.development).then((rows) =>
        expect(rows.map((row) => row.name), "own table unchanged").to.deep.eq(["one"])
      );
    });
    cy.then(() => expectSecondTableUntouched(second));
    cy.then(() => removeSecondWorkspace(second));
  });

  it("should ignore a created_by sent with a new table", () => {
    let creator;
    let claimed;
    let claimedId;
    const name = tjdbTableName("cb");
    onboardTjdbUser("builder").then((email) => (creator = email));
    onboardTjdbUser("builder").then((email) => (claimed = email));
    narrowBuilderTjdbRow();
    cy.apiUpdateGroupPermission("builder", { tjdbCreate: true, tjdbDelete: false });
    cy.then(() => cy.apiGetUserDetails(claimed)).then((response) => {
      claimedId = response.body.users.find((user) => user.email === claimed).user_id;
    });
    cy.then(() => loginToTjdbWorkspace(creator));
    cy.then(() =>
      tooljetDatabaseRequest("POST", "/table", {
        table_name: name,
        columns: [primaryKeyColumn, plainColumn("name")],
        foreign_keys: [],
        created_by: claimedId,
        createdBy: claimedId,
      }).then((response) => {
        expect(response.status).to.eq(201);
        tables.push(name);
      })
    );
    cy.then(() => loginToTjdbWorkspace());
    cy.then(() =>
      tooljetDatabaseRequest("GET", "/tables").then((response) => {
        const table = response.body.result.find((row) => row.table_name === name);
        expect(table.created_by, "created_by is the real creator").not.to.eq(claimedId);
      })
    );
    cy.then(() => loginToTjdbWorkspace(claimed));
    cy.then(() =>
      tooljetDatabaseRequest("POST", `/table/${name}/column`, { column: plainColumn("claimed_col") })
        .its("status")
        .should("eq", 403)
    );
    cy.then(() => loginToTjdbWorkspace(creator));
    cy.then(() =>
      tooljetDatabaseRequest("POST", `/table/${name}/column`, { column: plainColumn("creator_col") })
        .its("status")
        .should("eq", 201)
    );
    cy.then(() => loginToTjdbWorkspace());
  });

  it("should ask for a role change before Create or Delete is turned on for a group with an end user", () => {
    onboardTjdbUser("end-user").then((endUser) => {
      createTjdbGroup([endUser]).then((group) => {
        [tjdbGroupSelectors.createBox, tjdbGroupSelectors.deleteBox].forEach((box) => {
          openGroup(group.name, groupsSelector.permissionsLink);
          cy.get(box).should("not.be.checked").check({ force: true });
          visibleRoleChange().should("contain.text", endUser);
          cy.get(tjdbGroupSelectors.roleChangeModalClose).filter(":visible").first().click();
          groupFlags(group.id).then((flags) => {
            expect(flags.tjdbCreate, "Create stays off").to.eq(false);
            expect(flags.tjdbDelete, "Delete stays off").to.eq(false);
          });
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

  it("should ask for a role change before an Edit or Build with row is added to a group with an end user", () => {
    onboardTjdbUser("end-user").then((endUser) => {
      createTjdbGroup([endUser]).then((group) => {
        [tjdbGroupSelectors.modalEdit, tjdbGroupSelectors.modalBuildWith].forEach((level) => {
          openGroup(group.name, groupsSelector.granularLink);
          visibleAddPermission().click();
          visibleAddTjdb().click();
          cy.clearAndType(groupsSelector.permissionNameInput, tjdbEntityName("row"));
          cy.get(level).check({ force: true });
          cy.intercept("POST", "**/granular-permissions/tooljet-db").as("addRow");
          visibleConfirm().click();
          cy.wait("@addRow").its("response.statusCode").should("be.within", 400, 499);
          cy.get(tjdbGroupSelectors.roleErrorHeader).filter(":visible").should("have.text", "Cannot add this permission to the group");
          cy.get(tjdbGroupSelectors.roleErrorMessage).filter(":visible").should("contain.text", "change the following users role");
          cy.get(tjdbGroupSelectors.roleErrorUsers).filter(":visible").should("contain.text", endUser);
          cy.get(tjdbGroupSelectors.roleErrorClose).filter(":visible").first().click();
          listGranularRows(group.id).then((granular) =>
            expect(tjdbRowsOf(granular), "no row before the role change is approved").to.have.length(0)
          );
        });
      });
    });
  });

  it("should refuse non-admins on the ToolJet Database group permission endpoints", () => {
    let group;
    let row;
    let builder;
    let endUser;
    onboardTjdbUser("builder").then((email) => (builder = email));
    onboardTjdbUser("end-user").then((email) => (endUser = email));
    cy.then(() => createTjdbGroup()).then((created) => (group = created));
    cy.then(() => addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201));
    cy.then(() => listGranularRows(group.id)).then((granular) => (row = tjdbRowsOf(granular)[0]));
    const calls = () => [
      ["GET", "/v2/group-permissions/granular-permissions/addable-tooljet-db-tables"],
      ["PUT", `/v2/group-permissions/${group.id}`, { tjdbCreate: true, tjdbDelete: true }],
      [
        "POST",
        `/v2/group-permissions/${group.id}/granular-permissions/tooljet-db`,
        {
          name: tjdbEntityName("row"),
          groupId: group.id,
          isAll: true,
          type: "tooljet_db_table",
          createResourcePermissionObject: { action: { canEdit: true, canUse: false, canRunQuery: true }, resourcesToAdd: [] },
        },
      ],
      [
        "PUT",
        `/v2/group-permissions/granular-permissions/tooljet-db/${row.id}`,
        { isAll: true, actions: { canEdit: true, canUse: false, canRunQuery: true } },
      ],
      ["DELETE", `/v2/group-permissions/granular-permissions/tooljet-db/${row.id}`],
      ["POST", `/v2/group-permissions/${group.id}/duplicate`, { addPermission: true, addApps: true, addUsers: false, addDataSource: true, addTooljetDb: true }],
    ];
    [() => builder, () => endUser].forEach((who) => {
      cy.then(() => loginToTjdbWorkspace(who()));
      cy.then(() =>
        calls().forEach(([method, path, body]) =>
          tjdbPermissionRequest(method, path, body).then((response) =>
            expect(response.status, `${method} ${path} as a non-admin`).to.eq(403)
          )
        )
      );
    });
    cy.then(() => loginToTjdbWorkspace());
    cy.then(() => groupFlags(group.id)).then((flags) => {
      expect(flags.tjdbCreate, "Create unchanged").to.eq(false);
      expect(flags.tjdbDelete, "Delete unchanged").to.eq(false);
    });
    cy.then(() =>
      listGranularRows(group.id).then((granular) => {
        const rows = tjdbRowsOf(granular);
        expect(rows, "the row is still there, unchanged").to.have.length(1);
        expect(rows[0].isAll).to.eq(false);
        expect(rows[0].tooljetDbTablesGroupPermission.canEdit).to.eq(false);
      })
    );
    cy.then(() => tjdbPermissionRequest("GET", "/v2/group-permissions")).then((response) =>
      expect(response.body.groupPermissions.filter((candidate) => candidate.name.startsWith(`${group.name}_copy`)), "no copy").to.have.length(0)
    );
  });

  it("should change nothing for a foreign, removed, random or malformed grant id", () => {
    let group;
    let second;
    let secondGroupId;
    let secondRowId;
    const randomId = "0b7e6c1d-2a3f-4b5c-9d8e-7f6a5b4c3d2e";
    const update = { isAll: true, actions: { canEdit: true, canUse: false, canRunQuery: true } };
    secondWorkspaceWithTable().then((created) => (second = created));
    cy.then(() => cy.apiLogin(undefined, undefined, second.id));
    cy.then(() => createTjdbGroup()).then((created) => (secondGroupId = created.id));
    cy.then(() =>
      addTjdbGranularRow(secondGroupId, { canUse: true, tableIds: [second.table.id] }).its("status").should("eq", 201)
    );
    cy.then(() => listGranularRows(secondGroupId)).then((granular) => (secondRowId = tjdbRowsOf(granular)[0].id));
    cy.then(() => loginToTjdbWorkspace());
    cy.then(() => createTjdbGroup()).then((created) => (group = created));
    cy.then(() => addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t1.id] }).its("status").should("eq", 201));
    let removedId;
    cy.then(() => addTjdbGranularRow(group.id, { canUse: true, tableIds: [ctx.t2.id], name: tjdbEntityName("gone") }));
    cy.then(() => listGranularRows(group.id)).then((granular) => {
      removedId = tjdbRowsOf(granular).find((row) => row.tooljetDbTablesGroupPermission.groupTooljetDbTables[0].tableId === ctx.t2.id).id;
      return deleteTjdbGranularRow(removedId).its("status").should("be.oneOf", [200, 204]);
    });
    const answers = [];
    cy.then(() =>
      [
        ["foreign", secondRowId],
        ["removed", removedId],
        ["random", randomId],
        ["malformed", "not-a-grant-id"],
      ].forEach(([kind, grantId]) => {
        updateTjdbGranularRow(grantId, update).then((response) =>
          answers.push({ call: `PUT ${kind}`, status: response.status, body: tjdbBodyText(response.body) })
        );
        deleteTjdbGranularRow(grantId).then((response) =>
          answers.push({ call: `DELETE ${kind}`, status: response.status, body: tjdbBodyText(response.body) })
        );
      })
    );
    cy.then(() =>
      listGranularRows(group.id).then((granular) => {
        const rows = tjdbRowsOf(granular);
        expect(rows, "own group keeps its one row").to.have.length(1);
        expect(rows[0].isAll).to.eq(false);
      })
    );
    cy.then(() => cy.apiLogin(undefined, undefined, second.id));
    cy.then(() =>
      listGranularRows(secondGroupId).then((granular) => {
        const rows = tjdbRowsOf(granular);
        expect(rows, "the other workspace's row is still there").to.have.length(1);
        expect(rows[0].isAll, "and unchanged").to.eq(false);
        expect(rows[0].tooljetDbTablesGroupPermission.canEdit).to.eq(false);
      })
    );
    cy.then(() => removeSecondWorkspace(second));
    // the state checks above run first, so a bad status below still leaves evidence that nothing changed
    cy.then(() =>
      answers.forEach(({ call, status, body }) => {
        expect(status, `${call}: ${body.slice(0, 160)}`).to.be.within(400, 499);
        expect(body, `${call} names no foreign table`).not.to.include(second.table.name);
      })
    );
  });
});
