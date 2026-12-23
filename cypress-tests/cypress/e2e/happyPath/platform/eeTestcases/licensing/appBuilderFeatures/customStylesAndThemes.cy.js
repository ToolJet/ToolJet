import { fake } from "Fixtures/fake";
import { licenseSelectors } from "Selectors/platform/license";
import { commonEeSelectors } from "Selectors/platform/eeCommon";
import {
  PLAN_UPGRADE_MESSAGE,
  apiCreateLicenseTestApp,
  apiGetCustomStylesForApp,
  apiPromoteAndRelease,
  apiSaveCustomStyles,
  switchLicense,
  visitReleasedApp,
} from "Support/utils/platform/appBuilderLicense";

// Workspace custom CSS (features.customStyling) and custom themes (features.customThemes).
// The saved CSS is kept when the license expires but stops being served to apps,
// so released apps lose their custom styling until the license is renewed.
describe("App Builder license: custom styles and custom themes", () => {
  const marker = `license-css-marker-${Date.now()}`;
  const css = `.${marker} { color: rgb(1, 2, 3); }`;
  let app;

  const customCssTag = () => cy.get("#workspace-custom-css", { timeout: 30000 });

  before(() => {
    cy.apiLogin();
    switchLicense("valid");
    apiSaveCustomStyles(css).its("status").should("eq", 201);
    apiCreateLicenseTestApp(`${fake.companyName}-custom-css`).then((created) => {
      app = created;
      apiPromoteAndRelease(app);
    });
  });

  beforeEach(() => {
    cy.apiLogin();
  });

  after(() => {
    cy.apiLogin();
    switchLicense("valid");
    apiSaveCustomStyles("");
    cy.apiDeleteApp(app.appId);
  });

  it("applies workspace CSS to released apps on a paid license", () => {
    switchLicense("valid").then((access) => {
      expect(access.customStyling).to.eq(true);
      expect(access.customThemes).to.eq(true);
    });

    apiGetCustomStylesForApp().then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.css || res.body.styles).to.contain(marker);
    });
    visitReleasedApp(app.slug);
    customCssTag().should(($style) => expect($style.text()).to.contain(marker));
  });

  it("stops serving workspace CSS once the license expires, but keeps it saved", () => {
    switchLicense("expired").then((access) => {
      expect(access.customStyling).to.eq(false);
    });

    apiGetCustomStylesForApp().then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(PLAN_UPGRADE_MESSAGE);
    });
    apiSaveCustomStyles(".something { color: red; }").its("status").should("eq", 451);

    visitReleasedApp(app.slug);
    cy.get("#workspace-custom-css").should(($style) => {
      expect($style.text()).not.to.contain(marker);
    });

    // Workspace settings → Custom styles: the 451 opens the upgrade modal and the editor is locked.
    cy.visit(`/${Cypress.env("workspaceId")}/workspace-settings/custom-styles`);
    cy.get('[data-cy="modal-close"]').click();
    cy.get(licenseSelectors.paidFeatureButton).should("be.visible");
    cy.get('[data-cy="save-button"]').should("be.disabled");
  });

  it("blocks creating custom themes once the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.customThemes).to.eq(false);
    });

    cy.getAuthHeaders().then((headers) => {
      cy.request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/themes`,
        headers,
        body: { name: "Licensed theme" },
        failOnStatusCode: false,
      }).then((res) => {
        expect(res.status).to.eq(451);
      });
    });

    cy.visit(`/${Cypress.env("workspaceId")}/workspace-settings/themes`);
    cy.get(commonEeSelectors.createNewThemeButton).should("be.disabled");
    // No upgrade banner is asserted: ManageThemes shows it only when licenseStatus.isLicenseValid
    // is false, and an expired key reports isLicenseValid: true with isExpired: true.
  });

  it("serves the saved workspace CSS again after renewal", () => {
    switchLicense("expired");
    switchLicense("valid");

    apiGetCustomStylesForApp().then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.css || res.body.styles).to.contain(marker);
    });
    visitReleasedApp(app.slug);
    customCssTag().should(($style) => expect($style.text()).to.contain(marker));

    cy.visit(`/${Cypress.env("workspaceId")}/workspace-settings/themes`);
    cy.get(commonEeSelectors.createNewThemeButton).should("be.enabled");
  });
});
