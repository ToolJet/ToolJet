import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { sanitize, navigateToProfile } from "Support/utils/common";
import { visitAllUsersPage } from "Support/utils/platform/allUsers";
import { openUserActionMenu } from "Support/utils/platform/eeCommon";

const mfaSelectors = {
  securityNavItem: '[data-cy="security-list-item"]',
  twoFactorTab: '[data-cy="two-factor-authentication-list-item"]',
  instanceToggle: '[data-cy="enable-mfa-toggle"]',
  cardTitle: '[data-cy="card-title-two-factor-auth"]',
  statusPill: '[data-cy="mfa-status-pill"]',
  addAppButton: '[data-cy="mfa-add-app-button"]',
  manualSecret: '[data-cy="mfa-manual-secret"]',
  otpBox: (index) => `[data-cy="otp-input-box-${index}"]`,
  otpError: '[data-cy="otp-input-error"]',
  verifyInfo: '[data-cy="mfa-verify-info"]',
  resetMfaButton: '[data-cy="reset-mfa-button"]',
  disableMfaModalTitle: '[data-cy="disable-mfa-modal-title"]',
  confirmButton: '[data-cy="confirm-button"]',
};

const data = {};

const api = (method, path, body, headers = {}) =>
  cy.request({
    method,
    url: `${Cypress.env("server_host")}${path}`,
    headers: { "Tj-Workspace-Id": Cypress.env("workspaceId"), ...headers },
    body,
    failOnStatusCode: false,
  });

const typeOtp = (code) =>
  code.split("").forEach((digit, index) => cy.get(mfaSelectors.otpBox(index)).type(digit));

const setInstanceMfa = (enabled) => {
  cy.apiLogin();
  cy.visit("/settings/security");
  cy.get(mfaSelectors.twoFactorTab).click();
  cy.get(mfaSelectors.instanceToggle).then(($toggle) => {
    if ($toggle.is(":checked") === enabled) return;
    cy.intercept("PATCH", "**/api/instance-settings").as("saveMfaSetting");
    cy.wrap($toggle).click();
    if (!enabled) cy.get(mfaSelectors.confirmButton).click();
    cy.wait("@saveMfaSetting").its("response.statusCode").should("eq", 200);
  });
  cy.get(mfaSelectors.instanceToggle).should(enabled ? "be.checked" : "not.be.checked");
};

const userMfaFlag = (email) =>
  cy
    .task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `SELECT mfa_enabled FROM users WHERE email='${email}';`,
    })
    .then((resp) => resp.rows[0].mfa_enabled);

// Turns MFA on for the signed-in user through the API.
const enableMfaByApi = () =>
  api("GET", "/api/profile/mfa/setup").then((setup) => {
    expect(setup.status).to.eq(200);
    data.secret = setup.body.secret;
    return cy.task("totp", { secret: data.secret }).then((otp) =>
      api("POST", "/api/profile/mfa/confirm", { otp }).its("status").should("be.oneOf", [200, 201])
    );
  });

const fillLogin = () => {
  cy.visit("/login");
  cy.get(commonSelectors.workEmailInputField).type(data.email);
  cy.get(commonSelectors.passwordInputField).type("password");
  cy.get(commonSelectors.signInButton).click();
};

describe("Profile - two-factor authentication", () => {
  before(() => {
    setInstanceMfa(true);
  });

  after(() => {
    setInstanceMfa(false);
  });

  beforeEach(() => {
    data.userName = sanitize(fake.firstName);
    data.email = `mfa-${Date.now()}@example.com`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(data.userName, data.email, "builder");
    cy.apiLogout();
    cy.apiLogin(data.email, "password");
  });

  it("should turn on two-factor sign-in from the profile with an authenticator code [ATC-01]", () => {
    cy.intercept("GET", "**/api/profile/mfa/setup").as("mfaSetup");
    cy.intercept("POST", "**/api/profile/mfa/confirm").as("mfaConfirm");
    cy.visit("/");
    navigateToProfile();

    cy.get(mfaSelectors.cardTitle).should("be.visible");
    cy.get(mfaSelectors.statusPill).should("contain.text", "Inactive");
    cy.get(mfaSelectors.addAppButton).click();

    cy.wait("@mfaSetup").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body.otpauthUrl).to.include("otpauth://");
      data.secret = response.body.secret;
    });
    cy.get(mfaSelectors.manualSecret).should(($el) => expect($el.text()).to.include(data.secret));

    cy.then(() => cy.task("totp", { secret: data.secret })).then((otp) => typeOtp(otp));
    cy.contains("button", "Submit").click();

    cy.wait("@mfaConfirm").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.get(mfaSelectors.statusPill).should("contain.text", "Active");
    userMfaFlag(data.email).should("eq", true);
  });

  it("should refuse a wrong code when turning on two-factor sign-in [ATC-02]", () => {
    cy.intercept("POST", "**/api/profile/mfa/confirm").as("mfaConfirm");
    cy.visit("/");
    navigateToProfile();
    cy.get(mfaSelectors.addAppButton).click();

    typeOtp("000000");
    cy.contains("button", "Submit").click();

    cy.wait("@mfaConfirm").then(({ response }) => {
      expect(response.statusCode).to.eq(400);
      expect(response.body.message).to.eq("Invalid or expired code");
    });
    cy.get(mfaSelectors.otpError).should("be.visible");
    userMfaFlag(data.email).should("eq", false);
  });

  it("should ask for the code at sign-in and let the user in with a valid one [ATC-03]", () => {
    enableMfaByApi();
    cy.apiLogout();
    cy.clearCookies();
    cy.intercept("POST", "**/api/authenticate*").as("authenticate");
    cy.intercept("POST", "**/api/authenticate/mfa/verify").as("mfaVerify");

    fillLogin();
    cy.wait("@authenticate").then(({ response }) => {
      expect(response.body.mfa_required).to.eq(true);
      expect(response.body.mfa_token).to.be.a("string");
    });
    cy.get(mfaSelectors.verifyInfo).should("be.visible");

    cy.then(() => cy.task("totp", { secret: data.secret })).then((otp) => typeOtp(otp));
    cy.contains("button", "Submit").click();

    cy.wait("@mfaVerify").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.get(commonSelectors.homePageLogo, { timeout: 30000 }).should("be.visible");
  });

  it("should keep the user out at sign-in with a wrong code [ATC-04]", () => {
    enableMfaByApi();
    cy.apiLogout();
    cy.clearCookies();
    cy.intercept("POST", "**/api/authenticate/mfa/verify").as("mfaVerify");

    fillLogin();
    cy.get(mfaSelectors.verifyInfo).should("be.visible");
    typeOtp("000000");
    cy.contains("button", "Submit").click();

    cy.wait("@mfaVerify").then(({ response }) => {
      expect(response.statusCode).to.eq(400);
      expect(response.body.message).to.eq("Invalid or expired code");
    });
    cy.get(mfaSelectors.otpError).should("be.visible");
    cy.location("pathname").should("include", "/login");
  });

  it("should let a super admin turn off a user's two-factor sign-in, and refuse a workspace admin [ATC-05]", () => {
    enableMfaByApi();
    cy.apiGetUserDetails(data.email).then((res) => {
      data.userId = res.body.users.find((u) => u.email === data.email).user_id;
    });
    cy.apiLogout();

    data.adminEmail = `mfa-admin-${Date.now()}@example.com`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(sanitize(fake.firstName), data.adminEmail, "admin");
    cy.apiLogout();
    cy.apiLogin(data.adminEmail, "password");
    cy.then(() => api("PATCH", `/api/users/${data.userId}/mfa`, { enabled: false }))
      .its("status")
      .should("eq", 403);
    userMfaFlag(data.email).should("eq", true);
    cy.apiLogout();

    cy.intercept("PATCH", "**/api/users/*/mfa").as("disableMfa");
    visitAllUsersPage();
    openUserActionMenu(data.email);
    cy.get(mfaSelectors.resetMfaButton).click();
    cy.get(mfaSelectors.disableMfaModalTitle).should("be.visible");
    cy.get(mfaSelectors.confirmButton).click();

    cy.wait("@disableMfa").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.enabled).to.eq(false);
    });
    userMfaFlag(data.email).should("eq", false);
  });

  it("should hide two-factor setup when the instance setting is off [ATC-06]", () => {
    setInstanceMfa(false);
    cy.apiLogout();
    cy.apiLogin(data.email, "password");

    api("GET", "/api/profile/mfa/setup").then((res) => {
      expect(res.status).to.eq(403);
      expect(res.body.message).to.eq("Two-factor authentication is disabled for this instance");
    });
    cy.visit("/");
    navigateToProfile();
    cy.get(mfaSelectors.cardTitle).should("not.exist");

    setInstanceMfa(true);
  });
});
