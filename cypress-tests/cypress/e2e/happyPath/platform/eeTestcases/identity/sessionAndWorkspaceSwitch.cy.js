import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { sanitize } from "Support/utils/common";

const data = {};

const sql = (query) => cy.task("dbConnection", { dbconfig: Cypress.env("app_db"), sql: query });

describe("Session and workspace switching", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.email = `session-${stamp}@example.com`;
    data.workspaceName = `switch-${stamp}`;
    data.workspaceSlug = `switch-${stamp}`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(sanitize(fake.firstName), data.email, "builder");
  });

  it("should send the user to login when the session is no longer valid [ATC-01]", () => {
    cy.apiLogout();
    cy.apiLogin(data.email, "password");
    cy.visit("/");
    cy.get(commonSelectors.homePageLogo, { timeout: 30000 }).should("be.visible");

    sql(
      `DELETE FROM user_sessions WHERE user_id = (SELECT id FROM users WHERE email='${data.email}');`
    );
    cy.intercept("GET", "**/api/authorize*").as("authorize");
    cy.reload();

    cy.wait("@authorize").its("response.statusCode").should("eq", 401);
    cy.location("pathname", { timeout: 20000 }).should("include", "/login");
  });

  it("should switch to another workspace from the workspace menu [ATC-02]", () => {
    cy.apiCreateWorkspace(data.workspaceName, data.workspaceSlug).then((res) => {
      data.workspaceId = res.body.organization_id || res.body.id;
    });
    cy.visit("/");
    cy.intercept("GET", "**/api/switch/*").as("switchWorkspace");

    cy.get(commonSelectors.workspaceName).click();
    cy.get(`[data-cy="${data.workspaceName.toLowerCase()}-name-selector"]`).click();

    cy.wait("@switchWorkspace").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body.current_organization_slug ?? response.body.currentOrganizationSlug).to.eq(
        data.workspaceSlug
      );
    });
    cy.location("pathname").should("include", data.workspaceSlug);
    cy.get(commonSelectors.workspaceName).should("contain.text", data.workspaceName);
  });

  it("should refuse a workspace the user is not a member of and ask them to sign in [ATC-03]", () => {
    cy.apiCreateWorkspace(data.workspaceName, data.workspaceSlug).then((res) => {
      data.workspaceId = res.body.organization_id || res.body.id;
    });
    cy.apiLogout();
    cy.apiLogin(data.email, "password");

    cy.then(() =>
      cy.request({
        url: `${Cypress.env("server_host")}/api/switch/${data.workspaceId}`,
        failOnStatusCode: false,
      })
    ).then((res) => {
      expect(res.status).to.eq(401);
      expect(res.body.message).to.eq("User doesn't have access to this workspace");
    });

    cy.visit(`/${data.workspaceSlug}`);
    cy.location("pathname", { timeout: 20000 }).should("eq", `/login/${data.workspaceSlug}`);
    cy.location("search").should("include", "redirectTo=");
  });
});
