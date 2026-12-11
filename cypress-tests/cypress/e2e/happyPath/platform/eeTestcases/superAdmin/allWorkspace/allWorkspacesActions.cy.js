import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { instanceWorkspaceSelectors } from "Selectors/platform/superAdminSelectors";
import { sanitize } from "Support/utils/common";
import { openAllWorkspaces, searchWorkspace } from "Support/utils/platform/allWorkspace";
import { visitAllUsersPage } from "Support/utils/platform/allUsers";
import { openUserActionMenu } from "Support/utils/platform/eeCommon";

const data = {};

const sql = (query) => cy.task("dbConnection", { dbconfig: Cypress.env("app_db"), sql: query });

const changeStatusFromList = (workspaceName) => {
  searchWorkspace(workspaceName);
  cy.get(instanceWorkspaceSelectors.statusChangeButton).click({ force: true });
  cy.get(instanceWorkspaceSelectors.confirmButton).click();
};

const workspaceStatus = (workspaceId) =>
  sql(`SELECT status FROM organizations WHERE id='${workspaceId}';`).then((resp) => resp.rows[0].status);

describe("Instance settings - All Workspaces actions", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.workspaceName = `allws-${stamp}`;
    data.memberEmail = `allws-member-${stamp}@example.com`;
    cy.apiLogin();
    cy.apiCreateWorkspace(data.workspaceName, data.workspaceName).then(({ body }) => {
      data.workspaceId = body.organization_id || body.id;
    });
  });

  afterEach(() => {
    cy.apiLogin();
    sql(`SELECT id FROM organizations WHERE name='My workspace';`).then((resp) => {
      cy.request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/organizations/${resp.rows[0].id}/default`,
        failOnStatusCode: false,
      });
    });
  });

  it("should archive a workspace from the list and move it to the archived tab [ATC-01]", () => {
    cy.intercept("PATCH", "**/api/organizations/archive/*").as("archiveWorkspace");
    openAllWorkspaces();
    changeStatusFromList(data.workspaceName);

    cy.wait("@archiveWorkspace").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.status).to.eq("archived");
    });
    cy.get(instanceWorkspaceSelectors.tabArchived).click();
    searchWorkspace(data.workspaceName);
    cy.get(`[data-cy="${data.workspaceName}-workspace"]`).should("be.visible");
    cy.then(() => workspaceStatus(data.workspaceId)).should("eq", "archived");
  });

  it("should stop members opening an archived workspace [ATC-02]", () => {
    cy.then(() =>
      cy.apiLogin("dev@tooljet.io", "password", data.workspaceId)
    );
    cy.apiFullUserOnboarding(sanitize(fake.firstName), data.memberEmail, "builder", "password", data.workspaceName);
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(data.workspaceId));

    cy.apiLogout();
    cy.apiLogin(data.memberEmail, "password");
    cy.request({
      url: `${Cypress.env("server_host")}/api/session?workspaceSlug=${data.workspaceName}`,
      failOnStatusCode: false,
    }).then((res) => {
      expect(res.status).to.eq(400);
      expect(res.body.message).to.eq("Organization is Archived");
    });
    cy.visit(`/${data.workspaceName}`);
    cy.location("pathname", { timeout: 20000 }).should("include", "/switch-workspace-archived");
  });

  it("should unarchive a workspace from the archived tab [ATC-03]", () => {
    cy.then(() => cy.apiArchiveWorkspace(data.workspaceId));
    cy.intercept("PATCH", "**/api/organizations/unarchive/*").as("unarchiveWorkspace");
    openAllWorkspaces();
    cy.get(instanceWorkspaceSelectors.tabArchived).click();
    changeStatusFromList(data.workspaceName);

    cy.wait("@unarchiveWorkspace").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.status).to.eq("active");
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", "was successfully unarchived");
    cy.then(() => workspaceStatus(data.workspaceId)).should("eq", "active");
  });

  it("should generate a new password for a user and end their sessions [ATC-04]", () => {
    cy.apiFullUserOnboarding(sanitize(fake.firstName), data.memberEmail, "builder");
    cy.apiLogout();
    cy.apiLogin(data.memberEmail, "password");
    cy.apiLogout();
    cy.intercept("PATCH", "**/api/users/*/password/generate").as("generatePassword");

    visitAllUsersPage();
    openUserActionMenu(data.memberEmail);
    cy.get(instanceWorkspaceSelectors.passwordResetButton).click();
    cy.contains("label", "Automatically generate a password").click();
    cy.get(instanceWorkspaceSelectors.resetButton).click();

    cy.wait("@generatePassword").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body.newPassword).to.be.a("string").and.not.be.empty;
      data.newPassword = response.body.newPassword;
    });
    cy.then(() => cy.contains(data.newPassword).should("be.visible"));

    sql(
      `SELECT count(*)::int AS n FROM user_sessions WHERE user_id = (SELECT id FROM users WHERE email='${data.memberEmail}');`
    ).then((resp) => expect(resp.rows[0].n).to.eq(0));
    cy.then(() =>
      cy.request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/authenticate`,
        body: { email: data.memberEmail, password: data.newPassword },
      })
    )
      .its("status")
      .should("eq", 201);
    cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/authenticate`,
      body: { email: data.memberEmail, password: "password" },
      failOnStatusCode: false,
    })
      .its("status")
      .should("eq", 401);
  });

  it("should change the instance default workspace [ATC-05]", () => {
    cy.intercept("PATCH", "**/api/organizations/*/default").as("setDefaultWorkspace");
    openAllWorkspaces();

    cy.get(instanceWorkspaceSelectors.selectControl).click();
    cy.contains(instanceWorkspaceSelectors.selectOption, data.workspaceName).scrollIntoView().click();
    cy.contains("button", "Continue").click();

    cy.wait("@setDefaultWorkspace").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.url).to.include(data.workspaceId);
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", "Default workspace changed successfully!");
    sql(`SELECT is_default FROM organizations WHERE id='${data.workspaceId}';`).then((resp) =>
      expect(resp.rows[0].is_default).to.eq(true)
    );
  });
});
