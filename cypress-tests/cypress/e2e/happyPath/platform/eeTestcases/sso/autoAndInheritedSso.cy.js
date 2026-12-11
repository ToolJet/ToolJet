import { updateInstanceSettings } from "Support/utils/platform/eeCommon";

const data = {};
const googleButton = '[data-cy="google-sso-button"]';
const instanceSsoToggle = '[data-cy="instance-sso-toggle"]';
const googleConfig = (enabled) => ({
  type: "google",
  configs: { clientId: "cypress-google-client-id" },
  enabled,
});

const publicLoginConfig = (slug) =>
  cy.request(`${Cypress.env("server_host")}/api/login-configs/${slug}/public`).its("body");

describe("SSO - automatic sign-in and inherited instance SSO", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.workspaceName = `sso-${stamp}`;
    data.workspaceSlug = `sso-${stamp}`;
    cy.apiLogin();
    cy.apiCreateWorkspace(data.workspaceName, data.workspaceSlug).then(({ body }) => {
      data.workspaceId = body.organization_id || body.id;
    });
    cy.then(() => cy.apiLogin("dev@tooljet.io", "password", data.workspaceId));
  });

  afterEach(() => {
    cy.apiLogin();
    cy.apiUpdateSSOConfig(googleConfig(false), "instance");
    updateInstanceSettings("AUTOMATIC_SSO_LOGIN", "false");
  });

  it("should send the user straight to the provider when automatic SSO is on [ATC-01]", () => {
    updateInstanceSettings("ENABLE_WORKSPACE_LOGIN_CONFIGURATION", "true");
    cy.apiUpdateSSOConfig(googleConfig(true));
    cy.apiUpdateSSOConfig({ type: "form", enabled: false });
    cy.request({
      method: "PATCH",
      url: `${Cypress.env("server_host")}/api/login-configs/organization-general/inherit-sso`,
      headers: { "Tj-Workspace-Id": data.workspaceId },
      body: { inheritSSO: false },
    });
    cy.apiUpdateAutoSSO(true, "organization");
    cy.apiLogout();

    cy.intercept({ hostname: "accounts.google.com" }, { statusCode: 200, body: "<html>provider</html>" }).as(
      "providerRedirect"
    );
    cy.visit(`/login/${data.workspaceSlug}`);
    cy.wait("@providerRedirect").its("request.url").should("include", "cypress-google-client-id");
  });

  it("should offer the instance provider on the workspace login page when inherit is on [ATC-02]", () => {
    cy.apiUpdateSSOConfig(googleConfig(true), "instance");
    cy.intercept("PATCH", "**/api/login-configs/organization-general/inherit-sso").as("inheritSso");

    cy.visit(`/${data.workspaceSlug}/workspace-settings/workspace-login`);
    cy.get(instanceSsoToggle).then(($toggle) => {
      if (!$toggle.is(":checked")) cy.wrap($toggle).click();
    });
    cy.get(instanceSsoToggle).should("be.checked");

    publicLoginConfig(data.workspaceSlug).its("sso_configs.google.enabled").should("eq", true);
    cy.apiLogout();
    cy.visit(`/login/${data.workspaceSlug}`);
    cy.get(googleButton).should("be.visible");
  });

  it("should hide the instance provider on the workspace login page when inherit is off [ATC-03]", () => {
    cy.apiUpdateSSOConfig(googleConfig(true), "instance");
    cy.request({
      method: "PATCH",
      url: `${Cypress.env("server_host")}/api/login-configs/organization-general/inherit-sso`,
      headers: { "Tj-Workspace-Id": data.workspaceId },
      body: { inheritSSO: true },
    });
    cy.intercept("PATCH", "**/api/login-configs/organization-general/inherit-sso").as("inheritSso");

    cy.visit(`/${data.workspaceSlug}/workspace-settings/workspace-login`);
    cy.get(instanceSsoToggle).should("be.checked").click();
    cy.wait("@inheritSso").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.inheritSSO).to.eq(false);
    });

    publicLoginConfig(data.workspaceSlug).then((config) => {
      expect(config.sso_configs?.google?.enabled ?? false).to.eq(false);
    });
    cy.apiLogout();
    cy.visit(`/login/${data.workspaceSlug}`);
    cy.get(googleButton).should("not.exist");
  });
});
