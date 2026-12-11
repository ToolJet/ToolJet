import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { usersSelector } from "Selectors/platform/manageUsers";
import { profileSelector } from "Selectors/platform/profile";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { navigateToManageUsers, searchUser, navigateToProfile } from "Support/utils/common";
import { fillUserInviteForm, selectUserGroup, fetchAndVisitInviteLink } from "Support/utils/manageUsers";
import { createUserAndExpectStatus, createUserViaAPI } from "Support/utils/license";
import { signUpOnPlan, wsRequest } from "Support/utils/platform/workspaceLicence";

const data = {};
const suspendedMessage = "This account has been suspended by ToolJet. Contact ToolJet support for help.";

const inviteBuilderFromForm = (email) => {
  cy.intercept("POST", "**/api/organization-users").as("inviteUser");
  navigateToManageUsers();
  fillUserInviteForm(fake.firstName, email);
  selectUserGroup("Builder");
  cy.get(usersSelector.buttonInviteUsers).click();
  return cy.wait("@inviteUser").its("response");
};

const archiveFromList = (email) => {
  cy.intercept("POST", "**/api/organization-users/*/archive*").as("archiveUser");
  cy.intercept("POST", "**/api/organization-users/*/unarchive*").as("unarchiveUser");
  navigateToManageUsers();
  searchUser(email);
  cy.get(usersSelector.userActionButton).click();
  cy.get('[data-cy="archive-button"]').click();
};

describe("Cloud - guards and limits", { retries: 0 }, () => {
  beforeEach(() => {
    data.stamp = Date.now();
  });

  it("should show the builder limit on Free and refuse the builder invite with 451 [ATC-01]", () => {
    signUpOnPlan("basic", "cloud-free-invite");
    createUserAndExpectStatus(`cloud-b1-${data.stamp}@tooljet.test`, "builder", 201);
    cy.visit("/");
    inviteBuilderFromForm(`cloud-b2-${data.stamp}@tooljet.test`).then((response) => {
      expect(response.statusCode).to.eq(451);
      expect(response.body.message).to.contain("limit");
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", "limit");
  });

  it("should free a seat on archive and refuse unarchive into a full workspace [ATC-02]", () => {
    data.first = `cloud-seat1-${data.stamp}@tooljet.test`;
    data.second = `cloud-seat2-${data.stamp}@tooljet.test`;
    signUpOnPlan("basic", "cloud-seat");
    createUserAndExpectStatus(data.first, "builder", 201);
    cy.visit("/");

    archiveFromList(data.first);
    cy.wait("@archiveUser").its("response.statusCode").should("be.within", 200, 201);
    createUserAndExpectStatus(data.second, "builder", 201);

    archiveFromList(data.first);
    cy.wait("@unarchiveUser").then(({ response }) => {
      expect(response.statusCode).to.eq(451);
      expect(response.body.message).to.contain("limit");
    });
  });

  it("should block a data source that points at a private or metadata address [ATC-03]", () => {
    signUpOnPlan("team", "cloud-ssrf");
    data.dataSourceName = `cloud-ssrf-${data.stamp}`;
    cy.apiCreateDataSource(`${Cypress.env("server_host")}/api/data-sources`, data.dataSourceName, "restapi", [
      { key: "url", value: "http://169.254.169.254/latest/meta-data" },
      { key: "auth_type", value: "none" },
    ]);
    cy.intercept("POST", "**/api/data-sources/test-connection*").as("testConnection");
    cy.visit("/");
    cy.get(commonSelectors.globalDataSourceIcon).click();
    cy.get(`[data-cy="${data.dataSourceName.toLowerCase()}-button"]`, { timeout: 30000 }).click();
    cy.get(dataSourceSelector.buttonTestConnection).click();
    cy.wait("@testConnection").then(({ response }) => {
      expect(JSON.stringify(response.body)).to.match(/private network address|not allowed/i);
    });
    cy.contains(/private network address|not allowed/i).should("be.visible");
  });

  it("should show the workspace limit dialog and refuse a sixth workspace [ATC-04]", () => {
    signUpOnPlan("basic", "cloud-ws-cap").then(({ email, workspaceId }) => {
      data.email = email;
      Cypress._.times(4, (index) => cy.apiCreateWorkspace(`cap-${data.stamp}-${index}`, `cap-${data.stamp}-${index}`));
      cy.clearCookies();
      cy.apiLogin(email, "password", workspaceId);
    });
    cy.intercept("POST", "**/api/setup-organization*").as("createWorkspace");
    cy.visit("/");
    cy.get(commonSelectors.workspaceName).click();
    cy.get(commonSelectors.addWorkspaceButton).click();
    cy.clearAndType(commonSelectors.workspaceNameInputField, `cap-${data.stamp}-sixth`);
    cy.get(commonSelectors.createWorkspaceButton).click();
    cy.wait("@createWorkspace").then(({ response }) => {
      expect(response.statusCode).to.eq(451);
      expect(response.body.message).to.contain("(5/5)");
    });
    cy.contains("You have reached the number of workspaces").should("be.visible");
  });

  it("should hide SQL mode, workflows and the marketplace and refuse their requests [ATC-05]", () => {
    signUpOnPlan("team", "cloud-hidden").then(({ workspaceId }) => {
      data.workspaceId = workspaceId;
    });
    cy.visit("/");
    cy.get(commonSelectors.homePageLogo, { timeout: 30000 }).should("be.visible");
    cy.get('[data-cy="icon-workflows"]').should("not.exist");
    cy.get('[data-cy="icon-marketplace"]').should("not.exist");

    cy.visit("/integrations");
    cy.location("pathname", { timeout: 30000 }).should("not.contain", "/integrations");
    cy.then(() =>
      wsRequest(data.workspaceId, "POST", "/apps", { body: { name: `wf-${data.stamp}`, type: "workflow", icon: "sentfast" } })
        .its("status")
        .should("be.oneOf", [403, 451])
    );

    cy.apiCreateApp(`cloud-sql-${data.stamp}`);
    cy.apiAddQueryToApp({
      queryName: "sqlQuery",
      options: { operation: "sql_execution", sql_execution: { sqlQuery: "SELECT 1" } },
      dataSourceName: "tooljetdbdefault",
      dsKind: "tooljetdb",
    });
    cy.openApp();
    cy.get('[data-cy="list-query-sqlquery"]').click();
    cy.contains("SQL editor").should("not.exist");
    cy.then(() =>
      cy.getAuthHeaders().then((headers) =>
        cy
          .request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/data-queries/${Cypress.env("query-id")}/versions/${Cypress.env("version-id")}/run/${Cypress.env("environmentVersion-id")}`,
            headers: { ...headers, Cookie: `${headers.Cookie}; app_id=${Cypress.env("appId")}` },
            body: {},
            failOnStatusCode: false,
          })
          .its("body.message")
          .should("eq", "SQL execution is disabled")
      )
    );
  });

  it("should open the link-expired page for an expired invite and answer 410 [ATC-06]", function () {
    if (!Cypress.env("linkExpiryEnabled")) this.skip();
    data.invitee = `cloud-expired-${data.stamp}@tooljet.test`;
    signUpOnPlan("team", "cloud-expiry");
    createUserViaAPI(data.invitee, "end-user");
    cy.runSqlQueryOnDB(
      `UPDATE organization_users SET invitation_token_expiry = now() - interval '1 day' WHERE user_id = (SELECT id FROM users WHERE email='${data.invitee}');`
    );
    cy.intercept("GET", "**/api/**invit**").as("inviteCheck");
    cy.apiLogout();
    fetchAndVisitInviteLink(data.invitee);
    cy.wait("@inviteCheck").its("response.statusCode").should("eq", 410);
    cy.contains(/link (has )?expired/i, { timeout: 30000 }).should("be.visible");
  });

  it("should send a working link when an expired invite is resent [ATC-07]", function () {
    if (!Cypress.env("linkExpiryEnabled")) this.skip();
    data.invitee = `cloud-reinvite-${data.stamp}@tooljet.test`;
    signUpOnPlan("team", "cloud-reinvite").then(({ email, workspaceId }) => {
      data.adminEmail = email;
      data.workspaceId = workspaceId;
    });
    createUserViaAPI(data.invitee, "end-user");
    cy.runSqlQueryOnDB(
      `UPDATE organization_users SET invitation_token_expiry = now() - interval '1 day' WHERE user_id = (SELECT id FROM users WHERE email='${data.invitee}');`
    );
    cy.intercept("POST", "**/api/organization-users/*/resend-invite*").as("resendInvite");
    cy.visit("/");
    navigateToManageUsers();
    searchUser(data.invitee);
    cy.get(usersSelector.userActionButton).click();
    cy.contains(/resend invite|reinvite/i).click();
    cy.wait("@resendInvite").its("response.statusCode").should("be.within", 200, 201);

    cy.apiLogout();
    fetchAndVisitInviteLink(data.invitee);
    cy.contains(/link (has )?expired/i).should("not.exist");
    cy.get(commonSelectors.acceptInviteButton, { timeout: 30000 }).should("be.visible");
  });

  it("should stop a personal access token from working after a password change [ATC-08]", () => {
    signUpOnPlan("team", "cloud-pat").then(({ email }) => {
      data.adminEmail = email;
    });
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/personal-access-tokens`,
          headers,
          body: { name: `pat-${data.stamp}`, expiresAt: new Date(Date.now() + 86400000).toISOString() },
        })
        .then((res) => {
          expect(res.status).to.eq(201);
          data.pat = res.body.token;
        })
    );
    const validate = () =>
      cy.request({
        url: `${Cypress.env("server_host")}/api/personal-access-tokens/validate`,
        headers: { Authorization: `Bearer ${data.pat}` },
        failOnStatusCode: false,
      });
    cy.then(() => validate().its("status").should("eq", 200));

    cy.intercept("PATCH", "**/api/profile/password").as("changePassword");
    cy.visit("/");
    navigateToProfile();
    cy.get(profileSelector.currentPasswordField).type("password");
    cy.get(profileSelector.newPasswordField).type("password2");
    cy.get(profileSelector.confirmPasswordField).type("password2");
    cy.get(profileSelector.changePasswordButton).click();
    cy.wait("@changePassword").its("response.statusCode").should("be.within", 200, 204);

    cy.then(() => validate().its("status").should("eq", 401));
  });

  it("should keep the custom domain and login page after a workspace slug change [ATC-09]", () => {
    data.newSlug = `cloud-slug-${data.stamp}`;
    data.domain = `qa-${data.stamp}.example.com`;
    signUpOnPlan("team", "cloud-slug").then(({ workspaceId }) => {
      data.workspaceId = workspaceId;
      cy.apiSeedCustomDomain({ workspaceId, domain: data.domain, status: "active" });
    });
    cy.intercept("PATCH", "**/api/organizations").as("updateWorkspace");
    cy.visit("/");
    cy.get(commonSelectors.workspaceName).click();
    cy.get('[data-cy="edit-workspace-button"], [data-cy*="edit-workspace"]').first().click({ force: true });
    cy.clearAndType('[data-cy="workspace-slug-input-field"]', data.newSlug);
    cy.get('[data-cy="save-button"]').click();
    cy.wait("@updateWorkspace").its("response.statusCode").should("eq", 200);

    cy.then(() =>
      cy.runSqlQueryOnDB(`SELECT status FROM custom_domains WHERE organization_id='${data.workspaceId}';`).then((res) => {
        expect(res.rows[0]?.status).to.eq("active");
      })
    );
    cy.apiLogout();
    cy.visit(`/login/${data.newSlug}`);
    cy.get(commonSelectors.loginButton, { timeout: 30000 }).should("be.visible");
  });

  it("should show the suspended message to a banned user and let them in after unban [ATC-10]", function () {
    if (!Cypress.env("AUTH_TOKEN")) this.skip();
    signUpOnPlan("team", "cloud-ban").then(({ email, workspaceId }) => {
      data.adminEmail = email;
      data.workspaceId = workspaceId;
    });
    const ext = (method, path, body) =>
      cy.request({
        method,
        url: `${Cypress.env("server_host")}/api/ext${path}`,
        headers: { Authorization: Cypress.env("AUTH_TOKEN"), "Content-Type": "application/json" },
        body,
        failOnStatusCode: false,
      });
    cy.then(() => ext("POST", "/users/ban", { email: data.adminEmail }).its("status").should("be.within", 200, 201));

    cy.clearCookies();
    cy.intercept("POST", "**/api/authenticate*").as("login");
    cy.visit("/login");
    cy.then(() => cy.clearAndType(commonSelectors.workEmailInputField, data.adminEmail));
    cy.clearAndType(commonSelectors.passwordInputField, "password");
    cy.get(commonSelectors.signInButton).click();
    cy.wait("@login").then(({ response }) => {
      expect(response.statusCode).to.eq(401);
      expect(response.body.message).to.eq(suspendedMessage);
    });
    cy.contains(suspendedMessage).should("be.visible");

    cy.then(() => ext("DELETE", `/users/ban/${encodeURIComponent(data.adminEmail)}`).its("status").should("be.within", 200, 204));
    cy.then(() => cy.apiLogin(data.adminEmail, "password", data.workspaceId));
  });

  it("should export apps through the external API on Cloud [ATC-11]", function () {
    if (!Cypress.env("AUTH_TOKEN")) this.skip();
    signUpOnPlan("team", "cloud-ext-export").then(({ workspaceId }) => {
      data.workspaceId = workspaceId;
    });
    cy.apiCreateApp(`cloud-export-${data.stamp}`);
    cy.then(() =>
      cy
        .request({
          url: `${Cypress.env("server_host")}/api/ext/apps/export`,
          qs: { appId: Cypress.env("appId") },
          headers: { Authorization: Cypress.env("AUTH_TOKEN") },
          failOnStatusCode: false,
        })
        .then((res) => {
          expect(res.status).to.eq(200);
          expect(JSON.stringify(res.body)).to.include(`cloud-export-${data.stamp}`);
        })
    );
  });
});
