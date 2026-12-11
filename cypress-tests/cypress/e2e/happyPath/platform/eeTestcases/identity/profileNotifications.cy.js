const notificationsCard = '[data-cy="card-title-notifications"]';
const notificationsToggle = '[data-cy="ai-build-notifications-toggle"]';

const savedPreference = () =>
  cy
    .task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: "SELECT ai_build_notifications_enabled AS enabled FROM users WHERE email='dev@tooljet.io';",
    })
    .then((resp) => resp.rows[0].enabled);

describe("Profile settings - notifications", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.request({
      method: "PATCH",
      url: `${Cypress.env("server_host")}/api/profile/preferences`,
      body: { ai_build_notifications_enabled: true },
    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.request({
      method: "PATCH",
      url: `${Cypress.env("server_host")}/api/profile/preferences`,
      body: { ai_build_notifications_enabled: true },
    });
  });

  // The card is hidden when the browser has no Notification API.
  it("should save the AI build notifications switch and keep it after a reload [ATC-01]", () => {
    cy.intercept("PATCH", "**/api/profile/preferences").as("savePreference");
    cy.visit("/my-workspace/profile-settings");
    cy.get(notificationsCard).should("be.visible").and("have.text", "Notifications");
    cy.get(notificationsToggle).should("have.attr", "aria-checked", "true");

    cy.get(notificationsToggle).click();

    cy.wait("@savePreference").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.ai_build_notifications_enabled).to.eq(false);
    });
    savedPreference().should("eq", false);
    cy.reload();
    cy.get(notificationsToggle).should("have.attr", "aria-checked", "false");
  });
});
