import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { sanitize } from "Support/utils/common";

const data = {};

const sql = (query) => cy.task("dbConnection", { dbconfig: Cypress.env("app_db"), sql: query });

const expirePassword = (email) =>
  sql(`UPDATE users SET password_expiry = now() - interval '1 day' WHERE email='${email}';`);

const loginByForm = (email, password) => {
  cy.visit("/login");
  cy.get(commonSelectors.workEmailInputField).type(email);
  cy.get(commonSelectors.passwordInputField).type(password);
  cy.get(commonSelectors.signInButton).click();
};

const requestResetFromExpiredPage = (email) => {
  cy.intercept("POST", "**/api/password-expired-reset").as("expiredReset");
  cy.get('[data-cy="send-a-reset-link-button"]').click();
  cy.wait("@expiredReset").its("response.statusCode").should("be.oneOf", [200, 201]);
  return sql(`SELECT expired_password_token FROM users WHERE email='${email}';`).then(
    (resp) => resp.rows[0].expired_password_token
  );
};

const submitNewPassword = (token, password) => {
  cy.intercept("POST", "**/api/reset-password").as("resetPassword");
  cy.visit(`/reset-password/${token}`);
  cy.clearAndType(commonSelectors.newPasswordInputField, password);
  cy.clearAndType(commonSelectors.confirmPasswordInputField, password);
  cy.get(commonSelectors.resetPasswordButton).click();
  return cy.wait("@resetPassword");
};

describe("Password expiry", () => {
  beforeEach(() => {
    data.email = `expiry-${Date.now()}@example.com`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(sanitize(fake.firstName), data.email, "builder");
    cy.apiLogout();
    cy.clearCookies();
    expirePassword(data.email);
  });

  it("should stop sign-in with an expired password and open the expired-password page [ATC-01]", () => {
    cy.intercept("POST", "**/api/authenticate*").as("authenticate");
    loginByForm(data.email, "password");

    cy.wait("@authenticate").then(({ response }) => {
      expect(response.statusCode).to.eq(403);
      expect(response.body.message).to.eq("PASSWORD_EXPIRED");
      expect(response.body.email).to.eq(data.email);
    });
    cy.location("pathname").should("eq", "/password-expired");
    cy.location("search").should("include", "email=");
    cy.get('[data-cy="password-expired-description"]').should("be.visible");
  });

  it("should reset an expired password from the emailed link and sign in with the new one [ATC-02]", () => {
    loginByForm(data.email, "password");
    cy.location("pathname").should("eq", "/password-expired");

    requestResetFromExpiredPage(data.email).then((token) => {
      expect(token, "expired password token").to.be.a("string");
      submitNewPassword(token, "NewPassword1!").its("response.statusCode").should("be.oneOf", [200, 201]);
    });
    cy.get(commonSelectors.backToLoginButton).should("be.visible");

    cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/authenticate`,
      body: { email: data.email, password: "NewPassword1!" },
    })
      .its("status")
      .should("eq", 201);
  });

  it("should refuse the same password as the new one on an expired-password reset [ATC-03]", () => {
    loginByForm(data.email, "password");
    requestResetFromExpiredPage(data.email).then((token) => {
      submitNewPassword(token, "password").then(({ response }) => {
        expect(response.statusCode).to.eq(400);
        expect(response.body.message).to.eq(
          "New password must be different from your current password."
        );
      });
    });
    cy.location("pathname").should("include", "/reset-password/");
  });
});
