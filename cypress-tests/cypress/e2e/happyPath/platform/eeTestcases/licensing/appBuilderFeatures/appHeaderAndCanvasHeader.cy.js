import { fake } from "Fixtures/fake";
import {
  apiCreateLicenseTestApp,
  apiCreatePage,
  apiPromoteAndRelease,
  apiUpdatePage,
  apiUpdatePageSettings,
  openEditorPagesPanel,
  switchLicense,
  visitReleasedApp,
} from "Support/utils/platform/appBuilderLicense";

// Two page-navigation add-ons:
//  - hiding the app title and logo   (app.pages.features.appHeaderAndLogo → appPagesHeaderAndLogoEnabled)
//  - canvas page header and footer    (app.pages.features.canvasPageHeader/Footer → canvasPageHeaderEnabled/FooterEnabled)
// Both are gated in the frontend only; the saved settings are never removed.
describe("App Builder license: app title/logo and canvas page header/footer", () => {
  let app; // released: checked in the viewer
  let draftApp; // never released: checked in the editor (a released version opens frozen)

  before(() => {
    cy.apiLogin();
    switchLicense("valid");
    apiCreateLicenseTestApp(`${fake.companyName}-header-logo`).then((created) => {
      app = created;
      // A second page so the released app shows its page navigation.
      apiCreatePage(app, { name: "Second page", index: 1 }).its("status").should("eq", 201);
      // Saved while the plan allows it: title and logo hidden, canvas header and footer on.
      // style "text" pins the side navigation open so page names are visible.
      apiUpdatePageSettings(app, { hideHeader: true, hideLogo: true, style: "text" });
      // The page update API accepts one key per call.
      apiUpdatePage(app, app.homePageId, { pageHeader: { showOnDesktop: true, showOnMobile: true } });
      apiUpdatePage(app, app.homePageId, { pageFooter: { showOnDesktop: true, showOnMobile: true } });
      apiPromoteAndRelease(app);
    });
    apiCreateLicenseTestApp(`${fake.companyName}-header-logo-draft`).then((created) => {
      draftApp = created;
      apiUpdatePageSettings(draftApp, { hideHeader: true, hideLogo: true, style: "text" });
    });
  });

  beforeEach(() => {
    cy.apiLogin();
  });

  after(() => {
    cy.apiLogin();
    switchLicense("valid");
    cy.apiDeleteApp(app.appId);
    cy.apiDeleteApp(draftApp.appId);
  });

  it("hides the app title and logo and shows the canvas header and footer on a paid license", () => {
    switchLicense("valid").then((access) => {
      expect(access.appPagesHeaderAndLogoEnabled).to.eq(true);
      expect(access.canvasPageHeaderEnabled).to.eq(true);
      expect(access.canvasPageFooterEnabled).to.eq(true);
    });

    visitReleasedApp(app.slug);
    cy.get("[data-cy='pages-name-second-page']").should("be.visible");
    cy.get(".app-name").should("not.exist");
    cy.get("#canvas-header-slot").should("exist");
    cy.get(".canvas-footer-slot").should("exist");

    openEditorPagesPanel(draftApp);
    cy.get("[data-param='hideHeader'] input").should("be.enabled").and("not.be.checked");
    cy.get("[data-param='hideLogo'] input").should("be.enabled").and("not.be.checked");
  });

  it("shows the app title and logo again once the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.appPagesHeaderAndLogoEnabled).to.eq(false);
    });

    visitReleasedApp(app.slug);
    cy.get("[data-cy='pages-name-second-page']").should("be.visible");
    cy.get(".app-name").should("be.visible");
    cy.get(".app-name .app-text").should("be.visible");

    // In the editor the switches are forced on ("shown") and locked.
    openEditorPagesPanel(draftApp);
    cy.get("[data-param='hideHeader'] input").should("be.disabled").and("be.checked");
    cy.get("[data-param='hideLogo'] input").should("be.disabled").and("be.checked");
  });

  it("keeps rendering a canvas header and footer that were turned on before the license expired", () => {
    // Only the editor switches are gated; the canvas renders whatever was saved.
    switchLicense("expired").then((access) => {
      expect(access.canvasPageHeaderEnabled).to.eq(false);
      expect(access.canvasPageFooterEnabled).to.eq(false);
    });

    visitReleasedApp(app.slug);
    cy.get("#canvas-header-slot").should("exist");
    cy.get(".canvas-footer-slot").should("exist");
  });

  it("applies the saved title and logo settings again after renewal", () => {
    switchLicense("expired");
    switchLicense("valid");

    visitReleasedApp(app.slug);
    cy.get("[data-cy='pages-name-second-page']").should("be.visible");
    cy.get(".app-name").should("not.exist");
  });
});
