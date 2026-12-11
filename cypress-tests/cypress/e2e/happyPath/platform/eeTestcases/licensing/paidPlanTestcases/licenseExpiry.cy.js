import { licenseSelectors } from "Selectors/platform/license";

const bannerHeader = '[data-cy="warning-text-header"]';
const mfaPaidIcon = '[data-cy="enable-mfa-paid-feature-icon"]';
const createThemeButton = '[data-cy="create-new-theme-button"]';

const apiStatus = (method, path, body) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({ method, url: `${Cypress.env("server_host")}${path}`, headers, body, failOnStatusCode: false })
      .its("status")
  );

describe("Licence - expiry", () => {
  beforeEach(() => {
    cy.apiLogin();
  });

  afterEach(() => {
    cy.apiLogin();
    cy.apiUpdateLicense("valid");
  });

  // Needs a licence key named expiringSoon in the Cypress env, expiring within 14 days.
  it("should show the days left on the licence page when the licence is about to expire [ATC-01]", () => {
    cy.apiUpdateLicense("expiringSoon");
    cy.visit("/settings/license");

    cy.get(licenseSelectors.expiryStatus)
      .should("be.visible")
      .invoke("text")
      .should("match", /Expiring in \d+ days?/);
  });

  it("should show the expired banner once the licence has expired [ATC-02]", () => {
    cy.apiUpdateLicense("expired");
    cy.visit("/my-workspace");

    cy.get(bannerHeader).should("be.visible").and("contain.text", "Your license has expired!");
    cy.request(`${Cypress.env("server_host")}/api/license/access`).then((res) => {
      expect(res.status).to.eq(200);
      expect(JSON.stringify(res.body)).to.include('"isExpired":true');
    });
  });

  it("should lock paid features once the licence has expired [ATC-03]", () => {
    cy.apiUpdateLicense("expired");

    cy.visit("/settings/security");
    cy.get('[data-cy="two-factor-authentication-list-item"]').click();
    cy.get(mfaPaidIcon).should("be.visible");

    cy.visit("/my-workspace/workspace-settings/themes");
    cy.get(createThemeButton).should("be.disabled");

    apiStatus("POST", "/api/custom-styles", { styles: "body{}" }).should("eq", 451);
    apiStatus("GET", "/api/audit-logs?timeFrom=2020-01-01&timeTo=2020-01-02").should("eq", 451);
  });
});
