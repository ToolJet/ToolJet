import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { commonEeSelectors } from "Selectors/platform/eeCommon";
import { sanitize } from "Support/utils/common";

const data = {};

const instancePages = [
  "all-users",
  "manage-instance-settings",
  "all-workspaces",
  "white-labelling",
  "smtp",
  "license",
  "migrations",
];

const instanceRoutes = [
  { method: "GET", path: "/api/users" },
  { method: "GET", path: "/api/smtp" },
  { method: "GET", path: "/api/migration-runs" },
  { method: "PATCH", path: () => `/api/organizations/archive/${Cypress.env("workspaceId")}`, body: { status: "archived" } },
];

describe("Instance settings - workspace admin access", () => {
  beforeEach(() => {
    data.userName = sanitize(fake.firstName);
    data.email = `wsadmin-${Date.now()}@example.com`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(data.userName, data.email, "admin");
    cy.apiLogout();
    cy.apiLogin(data.email, "password");
  });

  it("should keep a workspace admin out of every instance page and API [ATC-01]", () => {
    cy.visit("/");
    cy.get(commonSelectors.settingsIcon).click();
    cy.get(commonEeSelectors.instanceSettingIcon).should("not.exist");

    instancePages.forEach((page) => {
      cy.visit(`/settings/${page}`);
      cy.location("pathname", { timeout: 15000 }).should("not.include", "/settings/");
    });

    instanceRoutes.forEach(({ method, path, body }) => {
      cy.request({
        method,
        url: `${Cypress.env("server_host")}${typeof path === "function" ? path() : path}`,
        headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
        body,
        failOnStatusCode: false,
      })
        .its("status")
        .should("eq", 403);
    });
  });
});
