import { dataSourceSelector } from "Selectors/marketplace/dataSource";

const ssrf = {
  tab: '[data-cy="outbound-requests-list-item"]',
  toggle: '[data-cy="ssrf-protection-toggle"]',
  enableConfirm: '[data-cy="ssrf-enable-confirm"]',
  input: '[data-cy="ssrf-allowlist-input"]',
  add: '[data-cy="ssrf-allowlist-add"]',
  row: '[data-cy="ssrf-allowlist-row"]',
  remove: '[data-cy="ssrf-allowlist-remove"]',
};

const privateUrl = "http://10.255.255.1";
const data = {};

const ssrfSettings = (body) =>
  cy.request({
    method: body ? "PUT" : "GET",
    url: `${Cypress.env("server_host")}/api/instance-settings/ssrf`,
    body,
  });

describe("Instance settings - security and migrations", () => {
  beforeEach(() => {
    cy.apiLogin();
    ssrfSettings().then(({ body }) => {
      data.originalSsrf = { enabled: body.enabled, allowed_addresses: body.allowed_addresses };
    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => ssrfSettings(data.originalSsrf));
  });

  it("should show the migration status to a super admin [ATC-01]", () => {
    cy.intercept("GET", "**/api/migration-runs*").as("migrationRuns");
    cy.visit("/settings/migrations");

    cy.wait("@migrationRuns").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
    });
    cy.contains("h3", "Migrations").should("be.visible");
  });

  it("should add an address to the outbound requests allowlist [ATC-02]", () => {
    data.entry = `allow-${Date.now()}.example.com`;
    cy.intercept("PUT", "**/api/instance-settings/ssrf").as("saveSsrf");
    cy.visit("/settings/security");
    cy.get(ssrf.tab).click();

    cy.get(ssrf.input).clear().type(data.entry);
    cy.get(ssrf.add).click();

    cy.wait("@saveSsrf").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.allowed_addresses).to.include(data.entry);
      expect(response.body.allowed_addresses).to.include(data.entry);
    });
    cy.contains(ssrf.row, data.entry).should("be.visible");
    cy.reload();
    cy.get(ssrf.tab).click();
    cy.contains(ssrf.row, data.entry).should("be.visible");
  });

  it("should refuse a data source test connection to a private address outside the allowlist [ATC-03]", () => {
    data.dataSourceName = `ssrf-rest-${Date.now()}`;
    ssrfSettings({ enabled: true, allowed_addresses: [] }).its("status").should("eq", 200);
    cy.apiCreateDataSource(
      `${Cypress.env("server_host")}/api/data-sources`,
      data.dataSourceName,
      "restapi",
      [{ key: "url", value: privateUrl, encrypted: false }]
    );
    // The setting reaches the query runtime within 30 seconds.
    cy.wait(31000);
    cy.intercept("POST", "**/api/data-sources/*/test-connection*").as("testConnection");

    cy.visit("/my-workspace/data-sources");
    cy.get(dataSourceSelector.dataSourceNameButton(data.dataSourceName)).click();
    cy.get(dataSourceSelector.buttonTestConnection).click();

    cy.wait("@testConnection").then(({ response }) => {
      expect(JSON.stringify(response.body)).to.include("Requests to 10.255.255.1 are blocked");
    });
    cy.get(dataSourceSelector.connectionFailedText).should("be.visible");
    cy.get(dataSourceSelector.connectionAlertText).should("contain.text", "are blocked");

    cy.then(() => cy.apiDeleteDataSource(data.dataSourceName));
  });
});
