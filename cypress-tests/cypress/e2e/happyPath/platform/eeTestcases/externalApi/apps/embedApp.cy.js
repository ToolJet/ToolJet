import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { apiRequest } from "Support/utils/externalApi";
import { setupAppWithSlug } from "Support/utils/apps";

const hostPath = "/cypress-embed-host";
const data = {};

// A minimal host page served from the ToolJet origin, so the framed app is same-origin and readable.
const serveHostPage = (src) =>
  cy.intercept("GET", `${hostPath}*`, {
    statusCode: 200,
    headers: { "content-type": "text/html" },
    body: `<!DOCTYPE html><html><body>
      <script>window.tjMessages = []; window.addEventListener("message", (e) => window.tjMessages.push(e.data));</script>
      <iframe id="tj-embed" src="${src}" style="width:1200px;height:800px"></iframe>
    </body></html>`,
  });

const frameBody = () =>
  cy
    .get("#tj-embed", { timeout: 30000 })
    .its("0.contentDocument.body", { timeout: 30000 })
    .should("not.be.empty")
    .then(cy.wrap);

const generateToken = (appId) =>
  apiRequest("POST", `${Cypress.env("server_host")}/api/ext/users/personal-access-token`, {
    email: "dev@tooljet.io",
    appId,
  }).then((res) => {
    expect(res.status).to.be.oneOf([200, 201]);
    return res.body.personalAccessToken;
  });

const embedUrl = (appId, slug, token) =>
  `/embed-apps/${appId}?${token ? `personal-access-token=${token}&` : ""}appSlug=${slug}`;

describe("External API - embedded apps", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.appName = `${fake.companyName}-embed-${stamp}`;
    data.slug = `embed-${stamp}`;
    cy.apiLogin();
  });

  afterEach(() => {
    cy.apiLogin();
    cy.apiDeleteApp();
  });

  it("should load the released app inside a frame with a valid token [ATC-01]", () => {
    setupAppWithSlug(data.appName, data.slug);
    cy.then(() => generateToken(Cypress.env("appId"))).then((token) => {
      data.token = token;
    });
    cy.intercept("POST", "**/api/ext/users/session").as("embedSession");
    cy.then(() => serveHostPage(embedUrl(Cypress.env("appId"), data.slug, data.token)));
    cy.apiLogout();

    cy.visit(hostPath);
    cy.wait("@embedSession").then(({ response }) => {
      expect(response.statusCode).to.be.oneOf([200, 201]);
      expect(response.body.signedPat).to.be.a("string").and.not.be.empty;
    });
    frameBody().find('[data-cy="draggable-widget-private"]', { timeout: 30000 }).should("be.visible");
    frameBody().find(commonSelectors.loginButton).should("not.exist");
  });

  it("should ask to be embedded outside a frame and tell the host page to log out without a token [ATC-02]", () => {
    setupAppWithSlug(data.appName, data.slug);
    cy.apiLogout();

    cy.then(() => cy.visit(embedUrl(Cypress.env("appId"), data.slug, "pat_anything")));
    cy.get(commonSelectors.toastMessage).should("contain.text", "This page must be embedded inside a parent application.");

    cy.then(() => serveHostPage(embedUrl(Cypress.env("appId"), data.slug)));
    cy.visit(hostPath);
    cy.window()
      .its("tjMessages", { timeout: 20000 })
      .should((messages) => {
        expect(messages).to.deep.include({ type: "TJ_EMBED_APP_LOGOUT", error: 400, message: "Missing token or appId" });
      });
  });

  it("should not serve an unreleased app inside a frame [ATC-03]", () => {
    cy.apiCreateApp(data.appName);
    cy.apiAddComponentToApp(data.appName, "private", {}, "Text", "private");
    cy.apiAddAppSlug(data.appName, data.slug);
    cy.then(() => generateToken(Cypress.env("appId"))).then((token) => {
      data.token = token;
    });
    cy.intercept("GET", "**/api/apps/validate-released-app-access/*").as("releasedAccess");
    cy.then(() => serveHostPage(embedUrl(Cypress.env("appId"), data.slug, data.token)));
    cy.apiLogout();

    cy.visit(hostPath);
    cy.wait("@releasedAccess", { timeout: 30000 }).its("response.statusCode").should("not.eq", 200);
    frameBody().find('[data-cy="draggable-widget-private"]').should("not.exist");
  });
});
