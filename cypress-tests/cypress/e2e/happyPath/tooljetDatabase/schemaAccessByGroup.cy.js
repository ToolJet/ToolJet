import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { tooljetDatabaseSelectors } from "Selectors/tooljetDatabase/tooljetDatabase";
import { apiAddUserToGroup, apiCreateGroup } from "Support/utils/manageGroups";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
} from "Support/utils/platform/customGroupGranularAccess";

const data = {};

const runSql = (sql) => cy.task("dbConnection", { dbconfig: Cypress.env("app_db"), sql });

const tablesInWorkspace = () =>
  runSql(`SELECT table_name FROM internal_tables WHERE organization_id='${Cypress.env("specWorkspaceId")}';`).then(
    (resp) => resp.rows.map((row) => row.table_name)
  );

// Logs in to the spec workspace and creates a table from the database page.
const createTableFromPage = (email, tableName) => {
  cy.apiLogout();
  cy.apiLogin(email, "password", Cypress.env("specWorkspaceId"));
  cy.intercept("POST", "**/api/tooljet-db/organizations/*/table").as("createTable");
  cy.visit(`/${Cypress.env("workspaceSlug")}/database`);
  cy.get(tooljetDatabaseSelectors.addTableButton, { timeout: 20000 }).click();
  cy.get(tooljetDatabaseSelectors.tableNameInput).clear().type(tableName);
  cy.get(commonSelectors.buttonSelector("Create")).click();
  return cy.wait("@createTable");
};

describe("ToolJet Database - schema access by group and role", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.tableName = `qa_grp_${stamp.toString(36)}`;
    data.builderEmail = `tjdb-builder-${stamp}@example.com`;
    data.groupName = `tjdb-crud-${stamp}`;
    createSpecWorkspace("tjdb-schema");
    loginAsAdmin();
    cy.apiUpdateGroupPermission("builder", { tjdbCRUD: false });
    cy.then(() =>
      cy.apiFullUserOnboarding(fake.firstName, data.builderEmail, "builder", "password", Cypress.env("workspaceSlug"))
    );
  });

  afterEach(() => {
    archiveSpecWorkspace();
    cy.then(() => data.superAdminEmail && runSql(`UPDATE users SET user_type='workspace' WHERE email='${data.superAdminEmail}';`));
  });

  it("should show the page to a builder without the ToolJet DB permission and refuse create table with 403 [ATC-01]", () => {
    createTableFromPage(data.builderEmail, data.tableName).its("response.statusCode").should("eq", 403);
    cy.get(commonSelectors.toastMessage).should("be.visible");
    tablesInWorkspace().should("not.include", data.tableName);
  });

  it("should let a member of a custom group with the ToolJet DB permission create a table from the page [ATC-02]", () => {
    loginAsAdmin();
    apiCreateGroup(data.groupName).then((groupId) => {
      cy.apiUpdateGroupPermission(data.groupName, { tjdbCRUD: true });
      cy.then(() => apiAddUserToGroup(groupId, data.builderEmail));
    });

    createTableFromPage(data.builderEmail, data.tableName).its("response.statusCode").should("eq", 201);
    cy.get(tooljetDatabaseSelectors.tableItem(data.tableName)).should("be.visible");
    tablesInWorkspace().should("include", data.tableName);
  });

  it("should let a super admin who is not a member create a table in the workspace [ATC-03]", () => {
    data.superAdminEmail = `tjdb-super-${Date.now()}@example.com`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(fake.firstName, data.superAdminEmail, "end-user", "password", "My workspace");
    cy.then(() => runSql(`UPDATE users SET user_type='instance' WHERE email='${data.superAdminEmail}';`));
    runSql(
      `SELECT count(*)::int AS n FROM organization_users ou JOIN users u ON u.id = ou.user_id
       WHERE u.email='${data.superAdminEmail}' AND ou.organization_id='${Cypress.env("specWorkspaceId")}';`
    )
      .its("rows.0.n")
      .should("eq", 0);

    createTableFromPage(data.superAdminEmail, data.tableName).its("response.statusCode").should("eq", 201);
    tablesInWorkspace().should("include", data.tableName);
  });
});
