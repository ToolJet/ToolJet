import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { usersSelector } from "Selectors/platform/manageUsers";
import { sanitize } from "Support/utils/common";
import { fillUserInviteForm, fetchAndVisitInviteLink } from "Support/utils/manageUsers";

const data = {};

const sql = (query) => cy.task("dbConnection", { dbconfig: Cypress.env("app_db"), sql: query });

const api = (method, path, body) =>
  cy.request({
    method,
    url: `${Cypress.env("server_host")}${path}`,
    headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
    body,
    failOnStatusCode: false,
  });

const workspaceInviteToken = (email, workspaceId) =>
  sql(
    `SELECT ou.invitation_token FROM organization_users ou JOIN users u ON u.id = ou.user_id WHERE u.email='${email}' AND ou.organization_id='${workspaceId}';`
  ).then((resp) => resp.rows[0].invitation_token);

const forgotPasswordToken = (email) =>
  api("POST", "/api/forgot-password", { email })
    .its("status")
    .should("be.oneOf", [200, 201])
    .then(() => sql(`SELECT forgot_password_token FROM users WHERE email='${email}';`))
    .then((resp) => resp.rows[0].forgot_password_token);

// An active member of My workspace invited into a second workspace.
const inviteExistingUserToNewWorkspace = () => {
  cy.apiCreateWorkspace(data.workspaceName, data.workspaceName).then(({ body }) => {
    data.workspaceId = body.organization_id || body.id;
  });
  cy.then(() => cy.apiLogin("dev@tooljet.io", "password", data.workspaceId));
  cy.apiUserInvite(data.userName, data.email);
  cy.then(() => workspaceInviteToken(data.email, data.workspaceId)).then((token) => {
    data.inviteToken = token;
  });
};

describe("Onboarding - links that no longer work", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.userName = sanitize(fake.firstName);
    data.email = `links-${stamp}@example.com`;
    data.workspaceName = `links-${stamp}`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(data.userName, data.email, "builder");
  });

  it("should refuse an expired workspace invite link [ATC-01]", () => {
    inviteExistingUserToNewWorkspace();
    cy.then(() =>
      sql(
        `UPDATE organization_users SET invitation_token_expiry = now() - interval '1 minute' WHERE invitation_token='${data.inviteToken}';`
      )
    );
    cy.apiLogout();
    cy.apiLogin(data.email, "password");

    cy.then(() => cy.visit(`/organization-invitations/${data.inviteToken}?oid=${data.workspaceId}`));
    cy.get('[data-cy="invite-link-expired"]', { timeout: 20000 }).should("be.visible");
    cy.then(() => api("POST", "/api/onboarding/accept-invite", { token: data.inviteToken })).then((res) => {
      expect(res.status).to.eq(410);
      expect(res.body.message).to.eq("WORKSPACE_INVITE_LINK_EXPIRED");
    });
  });

  it("should refuse an invite link that was already used [ATC-02]", () => {
    inviteExistingUserToNewWorkspace();
    cy.apiLogout();
    cy.apiLogin(data.email, "password");
    cy.then(() => api("POST", "/api/onboarding/accept-invite", { token: data.inviteToken }))
      .its("status")
      .should("be.oneOf", [200, 201]);

    cy.then(() => cy.visit(`/organization-invitations/${data.inviteToken}?oid=${data.workspaceId}`));
    cy.location("pathname", { timeout: 20000 }).should("not.include", "/organization-invitations/");
    cy.then(() => api("POST", "/api/onboarding/accept-invite", { token: data.inviteToken })).then((res) => {
      expect(res.status).to.eq(400);
      expect(res.body.message).to.eq("Invalid invitation link");
    });
  });

  it("should refuse a reset password link that was already used [ATC-03]", () => {
    cy.apiLogout();
    forgotPasswordToken(data.email).then((token) => {
      data.resetToken = token;
      api("POST", "/api/reset-password", { token, password: "NewPassword1!" }).its("status").should("be.oneOf", [200, 201]);
    });

    cy.intercept("GET", "**/api/reset-password/verify-token*").as("verifyToken");
    cy.then(() => cy.visit(`/reset-password/${data.resetToken}`));
    cy.wait("@verifyToken").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body).to.deep.include({ valid: false, reason: "invalid" });
    });
    cy.get('[data-cy="invalid-link"]').should("be.visible");
    cy.then(() => api("POST", "/api/reset-password", { token: data.resetToken, password: "Another1!" })).then(
      (res) => {
        expect(res.status).to.eq(404);
        expect(res.body.message).to.include("Invalid Reset Password URL");
      }
    );
  });

  it("should resend an expired invite and the new link opens the sign-up page [ATC-04]", () => {
    data.newEmail = `links-new-${Date.now()}@example.com`;
    data.newName = sanitize(fake.firstName);
    cy.apiUserInvite(data.newName, data.newEmail);
    sql(
      `UPDATE organization_users SET invitation_token_expiry = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE email='${data.newEmail}');`
    );
    sql(
      `UPDATE users SET invitation_token_expiry = now() - interval '1 minute' WHERE email='${data.newEmail}';`
    );
    sql(
      `SELECT ou.invitation_token FROM organization_users ou JOIN users u ON u.id = ou.user_id WHERE u.email='${data.newEmail}';`
    ).then((resp) => {
      data.oldToken = resp.rows[0].invitation_token;
    });
    cy.intercept("POST", "**/api/onboarding/resend-invite").as("resendInvite");

    cy.visit("/my-workspace/workspace-settings/users");
    cy.get(`[data-cy="${data.newName.toLowerCase().replace(/\s+/g, "-")}-user-reinvite"]`).click();

    cy.wait("@resendInvite").then(({ request, response }) => {
      expect(response.statusCode).to.be.oneOf([200, 201]);
      expect(request.body.email).to.eq(data.newEmail);
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", "Invite resent successfully");
    sql(
      `SELECT ou.invitation_token FROM organization_users ou JOIN users u ON u.id = ou.user_id WHERE u.email='${data.newEmail}';`
    ).then((resp) => expect(resp.rows[0].invitation_token).to.not.eq(data.oldToken));

    fetchAndVisitInviteLink(data.newEmail);
    cy.get('[data-cy="invite-link-expired"]').should("not.exist");
    cy.get(commonSelectors.signUpButton).should("be.visible");
  });

  it("should refuse inviting an email that is already a member [ATC-05]", () => {
    cy.intercept("POST", "**/api/organization-users").as("inviteUser");
    cy.visit("/my-workspace/workspace-settings/users");

    fillUserInviteForm(data.userName, data.email);
    cy.get(usersSelector.buttonInviteUsers).click();

    cy.wait("@inviteUser").then(({ response }) => {
      expect(response.statusCode).to.eq(400);
      expect(response.body.message.error).to.eq(
        "Duplicate email found. Please provide a unique email address."
      );
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", "Duplicate email");
  });

  it("should refuse an expired reset password link [ATC-06]", () => {
    cy.apiLogout();
    forgotPasswordToken(data.email).then((token) => {
      data.resetToken = token;
      sql(
        `UPDATE users SET forgot_password_token_expiry = now() - interval '1 minute' WHERE email='${data.email}';`
      );
    });

    cy.intercept("GET", "**/api/reset-password/verify-token*").as("verifyToken");
    cy.then(() => cy.visit(`/reset-password/${data.resetToken}`));
    cy.wait("@verifyToken").its("response.body").should("deep.include", { valid: false, reason: "expired" });
    cy.get('[data-cy="reset-link-expired"]').should("be.visible");
    cy.then(() => api("POST", "/api/reset-password", { token: data.resetToken, password: "NewPassword1!" })).then(
      (res) => {
        expect(res.status).to.eq(410);
        expect(res.body.message).to.eq("Reset password link has expired. Please request a new one.");
      }
    );
  });
});
