import { fake } from "Fixtures/fake";
import { apiRequest, invalidAuthHeader } from "Support/utils/externalApi";

const data = {};
const extUrl = (path) => `${Cypress.env("server_host")}/api/ext/${path}`;

const generateToken = (body, headers = {}) => apiRequest("POST", extUrl("users/personal-access-token"), body, headers);

const createSession = (appId, accessToken) =>
  cy.request({
    method: "POST",
    url: extUrl("users/session"),
    body: { appId, accessToken },
    failOnStatusCode: false,
  });

describe("External API - personal access token and session routes", () => {
  before(() => {
    const stamp = Date.now();
    data.appName = `${fake.companyName}-pat-${stamp}`;
    data.otherWorkspace = `pat-other-${stamp}`;
    data.otherAppName = `${fake.companyName}-pat-other-${stamp}`;

    cy.apiLogin();
    cy.apiCreateApp(data.appName).then(() => {
      data.appId = Cypress.env("appId");
    });
    cy.apiCreateWorkspace(data.otherWorkspace, data.otherWorkspace).then(({ body }) => {
      data.otherWorkspaceId = body.organization_id;
    });
    cy.then(() => cy.apiLogin("dev@tooljet.io", "password", data.otherWorkspaceId));
    cy.apiCreateApp(data.otherAppName).then(() => {
      data.otherAppId = Cypress.env("appId");
    });
    cy.apiLogin();
    cy.then(() => generateToken({ email: "dev@tooljet.io", appId: data.appId })).then((res) => {
      expect(res.status).to.be.oneOf([200, 201]);
      data.token = res.body.personalAccessToken || res.body.token || res.body.accessToken;
      expect(data.token).to.match(/^pat_/);
    });
  });

  after(() => {
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(data.otherWorkspaceId));
  });

  it("should refuse the session route with a bad token [ATC-01]", () => {
    createSession(data.appId, "pat_not-a-real-token").then((res) => {
      expect(res.status).to.eq(403);
      expect(res.body.message).to.eq("InvalidToken");
    });
  });

  it("should refuse the session route for another workspace's app [ATC-02]", () => {
    createSession(data.otherAppId, data.token).then((res) => {
      expect(res.status).to.eq(403);
      expect(res.body.message).to.eq("InvalidToken");
    });
  });

  it("should refuse the token route with a bad API token [ATC-03]", () => {
    generateToken({ email: "dev@tooljet.io", appId: data.appId }, invalidAuthHeader).then((res) => {
      expect(res.status).to.eq(403);
    });
  });

  it("should refuse the token route for an unknown user [ATC-04]", () => {
    generateToken({ email: `nobody-${Date.now()}@example.com`, appId: data.appId }).then((res) => {
      expect(res.status).to.eq(404);
      expect(res.body.message).to.eq("User not found");
    });
  });
});
