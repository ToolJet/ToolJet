const patSelectors = {
  navItem: '[data-cy="personal-access-token-list-item"]',
  createButton: '[data-cy="create-new-token-button"]',
  nameInput: '[data-cy="token-name-input"]',
  expiryInput: '[data-cy="token-expiry-input"]',
  submitButton: '[data-cy="submit-button"]',
  modalHeader: '[data-cy="modal-header"]',
  tokenValue: ".access-token-value",
  table: '[data-cy="access-tokens-table"]',
  row: (name) => `[data-cy="token-row-${name}"]`,
  revoke: (name) => `[data-cy="revoke-token-${name}"]`,
  revokeConfirm: '[data-cy="revoke-confirm"]',
  emptyState: '[data-cy="access-tokens-empty"]',
};

const data = {};

const tomorrowPlus = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

const validateToken = (token) =>
  cy.request({
    url: `${Cypress.env("server_host")}/api/personal-access-tokens/validate`,
    headers: { Authorization: `Bearer ${token}` },
    failOnStatusCode: false,
  });

const listTokens = () =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({ url: `${Cypress.env("server_host")}/api/personal-access-tokens`, headers }).its("body")
  );

describe("Workspace settings - personal access tokens", () => {
  beforeEach(() => {
    data.tokenName = `pat-${Date.now()}`;
    cy.apiLogin();
    cy.visit(`/${Cypress.env("workspaceSlug") || "my-workspace"}/workspace-settings`);
    cy.get(patSelectors.navItem).click();
  });

  afterEach(() => {
    listTokens().then((tokens) => {
      const list = Array.isArray(tokens) ? tokens : tokens.tokens || [];
      list
        .filter((token) => token.name === data.tokenName)
        .forEach((token) =>
          cy.getAuthHeaders().then((headers) =>
            cy.request({
              method: "DELETE",
              url: `${Cypress.env("server_host")}/api/personal-access-tokens/${token.id}`,
              headers,
              failOnStatusCode: false,
            })
          )
        );
    });
  });

  it("should create a token, show it once and accept it on the validate route [ATC-01]", () => {
    cy.intercept("POST", "**/api/personal-access-tokens").as("createToken");

    cy.get(patSelectors.createButton).click();
    cy.get(patSelectors.nameInput).type(data.tokenName);
    cy.get(patSelectors.expiryInput).type(tomorrowPlus(7));
    cy.get(patSelectors.submitButton).click();

    cy.wait("@createToken").then(({ response }) => {
      expect(response.statusCode).to.eq(201);
      expect(response.body.name).to.eq(data.tokenName);
      expect(response.body.token).to.be.a("string").and.not.be.empty;
      data.token = response.body.token;
    });
    cy.get(patSelectors.modalHeader).should("have.text", "Token created");
    cy.get(patSelectors.tokenValue).should(($el) => expect($el.text()).to.eq(data.token));

    cy.get(patSelectors.submitButton).click();
    cy.get(patSelectors.table).find(patSelectors.row(data.tokenName)).should("be.visible");
    cy.then(() => cy.contains(data.token).should("not.exist"));

    listTokens().then((tokens) => {
      const list = Array.isArray(tokens) ? tokens : tokens.tokens || [];
      const saved = list.find((token) => token.name === data.tokenName);
      expect(saved, "listed token").to.exist;
      expect(saved).to.not.have.property("token");
    });
    cy.then(() =>
      validateToken(data.token).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.organizationId).to.eq(Cypress.env("workspaceId"));
      })
    );
  });

  it("should revoke a token from the list and refuse it afterwards [ATC-02]", () => {
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/personal-access-tokens`,
          headers,
          body: { name: data.tokenName, expiresAt: tomorrowPlus(7) },
        })
        .then((res) => {
          expect(res.status).to.eq(201);
          data.token = res.body.token;
        })
    );
    cy.reload();
    cy.intercept("DELETE", "**/api/personal-access-tokens/*").as("revokeToken");

    cy.get(patSelectors.revoke(data.tokenName)).click();
    cy.get(patSelectors.revokeConfirm).click();

    cy.wait("@revokeToken").its("response.statusCode").should("be.oneOf", [200, 204]);
    cy.get(patSelectors.row(data.tokenName)).should("not.exist");
    cy.then(() =>
      validateToken(data.token).then((res) => {
        expect(res.status).to.eq(401);
        expect(res.body.message).to.eq("Invalid personal access token");
      })
    );
  });
});
