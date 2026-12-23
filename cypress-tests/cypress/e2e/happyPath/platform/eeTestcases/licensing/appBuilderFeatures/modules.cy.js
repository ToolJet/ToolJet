import { fake } from "Fixtures/fake";
import { PLAN_UPGRADE_MESSAGE, switchLicense } from "Support/utils/platform/appBuilderLicense";

// Reusable app modules (modules.enabled → modulesEnabled). Existing modules are kept when
// the license expires, but they can't be created or edited; module instances placed in
// apps render dimmed in the editor and render nothing in the released app until renewal.
describe("App Builder license: modules", () => {
  let moduleId;

  const createModule = (name) =>
    cy.getAuthHeaders().then((headers) =>
      cy.request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/modules`,
        headers,
        body: { name, icon: "floppydisk", type: "module" },
        failOnStatusCode: false,
      })
    );

  before(() => {
    cy.apiLogin();
    switchLicense("valid");
    createModule(`${fake.companyName}-module`).then((res) => {
      expect(res.status).to.eq(201);
      moduleId = res.body.id;
    });
  });

  beforeEach(() => {
    cy.apiLogin();
  });

  after(() => {
    cy.apiLogin();
    switchLicense("valid");
    cy.apiDeleteApp(moduleId);
  });

  it("lets builders open modules on a paid license", () => {
    switchLicense("valid").then((access) => {
      expect(access.modulesEnabled).to.eq(true);
    });
    cy.visit(`/${Cypress.env("workspaceId")}/apps/${moduleId}`);
    cy.url().should("include", `/apps/${moduleId}`);
    cy.url().should("not.include", "/error/restricted");
  });

  it("blocks creating modules and opening existing ones once the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.modulesEnabled).to.eq(false);
    });

    createModule(`${fake.companyName}-module-expired`).then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(PLAN_UPGRADE_MESSAGE);
    });

    // The existing module is kept...
    cy.getAuthHeaders().then((headers) => {
      cy.request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/apps/${moduleId}`,
        headers,
      })
        .its("status")
        .should("eq", 200);
    });
    // ...but the module editor redirects to the restricted page.
    cy.visit(`/${Cypress.env("workspaceId")}/apps/${moduleId}`);
    cy.url({ timeout: 30000 }).should("include", "/error/restricted");
  });

  it("treats a paid plan without modules the same as an expired license", () => {
    switchLicense("appBuilderFeaturesNotIncluded").then((access) => {
      expect(access.licenseStatus.isExpired).to.eq(false);
      expect(access.modulesEnabled).to.eq(false);
    });
    createModule(`${fake.companyName}-module-not-included`).its("status").should("eq", 451);
  });

  it("reopens existing modules after renewal", () => {
    switchLicense("expired");
    switchLicense("valid");
    cy.visit(`/${Cypress.env("workspaceId")}/apps/${moduleId}`);
    cy.url().should("include", `/apps/${moduleId}`);
    cy.url().should("not.include", "/error/restricted");
  });
});
