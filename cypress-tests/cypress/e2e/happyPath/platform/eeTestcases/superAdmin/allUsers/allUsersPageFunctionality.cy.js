import { instanceSettingsSelector } from "Constants/selectors/platform/eeCommon";
import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { cleanAllUsers } from "Support/utils/manageUsers";
import {
  loginAndExpectToast,
  verifyArchiveUserModalUI,
  verifyUnarchiveUserModal,
  visitAllUsersPage,
} from "Support/utils/platform/allUsers";
import { sanitize } from "Support/utils/common";

const data = {
  userName: sanitize(fake.firstName),
  get userEmail() {
    return `${this.userName}@example.com`;
  },
};

describe("Instance Settings - All Users UI", () => {
  beforeEach(() => {
    cy.defaultWorkspaceLogin();
    cleanAllUsers();
    cy.apiFullUserOnboarding(data.userName, data.userEmail, "admin");
    cy.apiLogout();
    visitAllUsersPage();
  });

  it("should archive and unarchive a user across all workspaces from the instance [ATC-01]", () => {
    const statuses = () =>
      cy
        .task("dbConnection", {
          dbconfig: Cypress.env("app_db"),
          sql: `SELECT u.status AS user_status, array_agg(DISTINCT ou.status) AS workspace_statuses FROM users u JOIN organization_users ou ON ou.user_id = u.id WHERE u.email='${data.userEmail}' GROUP BY u.status;`,
        })
        .then((resp) => resp.rows[0]);
    cy.intercept("POST", "**/api/organization-users/*/archive-all").as("archiveAll");
    cy.intercept("POST", "**/api/organization-users/*/unarchive-all").as("unarchiveAll");

    //Instance level archive and login verification
    verifyArchiveUserModalUI(data.userName, data.userEmail);
    cy.wait("@archiveAll").its("response.statusCode").should("be.oneOf", [200, 201]);
    statuses().then((row) => {
      expect(row.user_status).to.eq("archived");
      expect(row.workspace_statuses).to.deep.eq(["archived"]);
    });
    cy.apiLogout();

    cy.wait(2000);
    loginAndExpectToast(
      data.userEmail,
      "You have been archived from this instance. Contact super admin to know more."
    );

    //Workspace level unarchive and login verification
    visitAllUsersPage();
    verifyUnarchiveUserModal(data.userName, data.userEmail);
    cy.wait("@unarchiveAll").its("response.statusCode").should("be.oneOf", [200, 201]);
    statuses().its("user_status").should("eq", "active");
    cy.apiLogout();

    cy.wait(2000);
    loginAndExpectToast(
      data.userEmail,
      "You have been archived from this workspace. Sign in to another workspace or contact admin to know more."
    );

    //Workspace level unarchive and login verification
    visitAllUsersPage();
    cy.waitForElement(commonSelectors.inputUserSearch);
    cy.clearAndType(commonSelectors.inputUserSearch, data.userEmail);
    cy.get(instanceSettingsSelector.viewButton(data.userName)).click();
    cy.get(instanceSettingsSelector.userStatusChangeButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      "The user has been unarchived"
    );
    cy.apiLogout();

    cy.wait(2000);
    loginAndExpectToast(data.userEmail, "Invalid credentials");
  });
});
