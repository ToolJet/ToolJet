import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { aiSelectors } from "Selectors/platform/ai";

const data = {};

const openCopilot = (appName) => {
  cy.apiCreateApp(appName);
  cy.openApp(appName);
  cy.get(aiSelectors.showDsPopoverButton, { timeout: 10000 }).click();
  cy.get('[data-cy="ds-sample data source"]').click();
  cy.hideTooltip();
  cy.get(".codehinter-copilot-btn").click();
  cy.get(".tooltip").invoke("css", "display", "none");
};

const askCopilot = (prompt) => {
  cy.get("#prompt-input").click({ force: true });
  cy.get("#prompt-input").type(prompt);
  cy.get(".submit").click();
};

describe("AI Copilot - regenerate and out of credits", () => {
  beforeEach(() => {
    data.appName = `${fake.companyName}-copilot-${Date.now()}`;
    cy.apiLogin();
    cy.apiUpdateLicense("ai-credit");
  });

  afterEach(() => {
    cy.apiDeleteApp();
  });

  it("should regenerate a Copilot answer with the same prompt [ATC-01]", () => {
    cy.intercept("POST", "**/api/ai/copilot").as("copilot");
    openCopilot(data.appName);
    askCopilot("get all users");

    cy.wait("@copilot", { timeout: 60000 }).then(({ request, response }) => {
      expect(response.statusCode).to.eq(201);
      data.firstPrompt = request.body.prompt;
    });
    cy.get(".content", { timeout: 60000 }).should("contain.text", "SELECT");

    cy.contains("button", "Regenerate").click();
    cy.wait("@copilot", { timeout: 60000 }).then(({ request, response }) => {
      expect(response.statusCode).to.eq(201);
      expect(request.body.prompt).to.eq(data.firstPrompt);
    });
    cy.get(".content", { timeout: 60000 }).should("contain.text", "SELECT");
  });

  it("should show the out-of-credits message and send no Copilot request [ATC-02]", () => {
    // The balance comes from the credits gateway, so it is stubbed to zero here.
    cy.intercept("GET", "**/api/ai/get-credits-balance", {
      statusCode: 200,
      body: {
        aiPlan: "credits",
        aiFeaturesEnabled: true,
        remaining: { total: 0, topup: 0, recurring: 0 },
        plan: { total: 100, topup: 0, recurring: 100 },
      },
    }).as("balance");
    cy.intercept("POST", "**/api/ai/copilot", cy.spy().as("copilotCall"));

    openCopilot(data.appName);
    cy.wait("@balance");
    cy.contains("You've reached your limit for AI credits.").should("be.visible");
    askCopilot("get all users");

    cy.get("@copilotCall").should("not.have.been.called");
    cy.get(commonSelectors.toastMessage).should("not.exist");
  });
});
