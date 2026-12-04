import { fake } from "Fixtures/fake";
import {
  apiCreateLicenseTestApp,
  apiGetEditorApp,
  apiGetReleasedApp,
  apiPromoteAndRelease,
  apiUpdateGlobalSettings,
  switchLicense,
} from "Support/utils/platform/appBuilderLicense";

// App JS libraries (app.features.jsLibraries → appJsLibraries). The editor hides the
// Libraries panel when the feature is off; the app's saved libraries are kept.
//
// NOTE: on EE the server keeps sending saved libraries to the editor, preview and released
// app after expiry, so they keep loading. CE strips them (server/src/modules/apps/service.ts),
// and the server comment in app-data-revision.ts says they are stripped. The last test pins
// today's EE behaviour so a change is noticed; flip it if the gap is fixed.
describe("App Builder license: app JS libraries", () => {
  const libraries = {
    javascript: [{ name: "dayjs", url: "https://cdn.jsdelivr.net/npm/dayjs@1/dayjs.min.js" }],
  };
  let app;

  // The editor payload nests settings under editing_version; the released-app payload has them at the top.
  const librariesIn = (body) =>
    (
      body.editing_version?.global_settings ||
      body.editing_version?.globalSettings ||
      body.global_settings ||
      body.globalSettings ||
      {}
    ).libraries;

  before(() => {
    cy.apiLogin();
    switchLicense("valid");
    apiCreateLicenseTestApp(`${fake.companyName}-js-libraries`).then((created) => {
      app = created;
      apiUpdateGlobalSettings(app, { libraries });
      apiPromoteAndRelease(app);
    });
  });

  beforeEach(() => {
    cy.apiLogin();
  });

  after(() => {
    cy.apiLogin();
    switchLicense("valid");
    cy.apiDeleteApp(app.appId);
  });

  it("shows the Libraries panel and serves the app's libraries on a paid license", () => {
    switchLicense("valid").then((access) => {
      expect(access.appJsLibraries).to.eq(true);
    });

    apiGetReleasedApp(app.slug).then((res) => {
      expect(librariesIn(res.body)).to.deep.eq(libraries);
    });

    cy.openApp("", Cypress.env("workspaceId"), app.appId, "[data-cy='right-sidebar-page-settings-button']");
    cy.get("[data-cy='left-sidebar-libraries-button']").should("be.visible");
  });

  it("hides the Libraries panel once the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.appJsLibraries).to.eq(false);
    });

    cy.openApp("", Cypress.env("workspaceId"), app.appId, "[data-cy='right-sidebar-page-settings-button']");
    cy.get("[data-cy='left-sidebar-page-settings-button'], [data-cy='right-sidebar-page-settings-button']").should(
      "exist"
    );
    cy.get("[data-cy='left-sidebar-libraries-button']").should("not.exist");
  });

  it("keeps saved libraries and still serves them after expiry (current EE behaviour)", () => {
    switchLicense("expired");

    apiGetEditorApp(app.appId).then((res) => {
      expect(librariesIn(res.body), "editor payload").to.deep.eq(libraries);
    });
    apiGetReleasedApp(app.slug).then((res) => {
      expect(librariesIn(res.body), "released app payload").to.deep.eq(libraries);
    });

    switchLicense("valid");
    apiGetReleasedApp(app.slug).then((res) => {
      expect(librariesIn(res.body), "after renewal").to.deep.eq(libraries);
    });
  });
});
