import { fake } from "Fixtures/fake";
import {
  PLAN_UPGRADE_MESSAGE,
  apiCreateLicenseTestApp,
  apiRelease,
  switchLicense,
} from "Support/utils/platform/appBuilderLicense";

// Version lifecycle features in the editor:
//  - promote between environments (features.multiEnvironment, app.features.promote)
//  - app history (app.features.history → appHistory)
//  - version compare / review (app.features.versionReview → versionReview)
describe("App Builder license: release, app history and version compare", () => {
  let app;

  const request = (method, path, body) =>
    cy.getAuthHeaders().then((headers) =>
      cy.request({
        method,
        url: `${Cypress.env("server_host")}/api${path}`,
        headers,
        body,
        failOnStatusCode: false,
      })
    );

  beforeEach(() => {
    cy.apiLogin();
    switchLicense("valid");
    apiCreateLicenseTestApp(`${fake.companyName}-lifecycle`).then((created) => {
      app = created;
      request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}`, { name: "v1", status: "PUBLISHED" })
        .its("status")
        .should("be.oneOf", [200, 201, 204]);
    });
  });

  afterEach(() => {
    cy.apiLogin();
    switchLicense("valid");
    cy.apiDeleteApp(app.appId);
  });

  it("requires promotion to production before release on a paid license", () => {
    apiRelease(app).then((res) => {
      expect(res.status).to.eq(400);
      expect(res.body.message).to.eq("You can only release when the version is promoted to production");
    });
  });

  it("drops the promote step and releases straight from development once the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.multiEnvironment).to.eq(false);
      expect(access.promote).to.eq(false);
    });

    request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}/promote`, {
      currentEnvironmentId: app.environmentId,
    }).then((res) => {
      expect(res.status).to.eq(400);
      expect(res.body.message).to.eq("You do not have permissions to perform this action");
    });

    apiRelease(app).its("status").should("eq", 200);
  });

  it("locks app history once the license expires and unlocks it after renewal", () => {
    request("GET", `/app-history/apps/versions/${app.versionId}`).its("status").should("eq", 200);
    cy.openApp("", Cypress.env("workspaceId"), app.appId, "[data-cy='right-sidebar-page-settings-button']");
    cy.get("[data-cy='left-sidebar-app-history-button']").should("be.visible");

    switchLicense("expired").then((access) => {
      expect(access.appHistory).to.eq(false);
    });
    request("GET", `/app-history/apps/versions/${app.versionId}`).then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(PLAN_UPGRADE_MESSAGE);
    });
    // The sidebar entry stays but turns into an upsell (its data-cy is built from the tooltip).
    cy.openApp("", Cypress.env("workspaceId"), app.appId, "[data-cy='right-sidebar-page-settings-button']");
    cy.get("[data-cy='left-sidebar-app-history-button']").should("not.exist");
    cy.get("[data-cy='left-sidebar-app-history-available-on-pro-and-above-button']").should("be.visible");

    switchLicense("valid");
    request("GET", `/app-history/apps/versions/${app.versionId}`).its("status").should("eq", 200);
  });

  it("locks version compare once the license expires", () => {
    const diffPath = `/v2/apps/${app.appId}/versions/${app.versionId}/diff?base=${app.versionId}`;
    request("GET", diffPath).its("status").should("eq", 200);

    switchLicense("expired").then((access) => {
      expect(access.versionReview).to.eq(false);
    });
    request("GET", diffPath).then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(PLAN_UPGRADE_MESSAGE);
    });

    switchLicense("appBuilderFeaturesNotIncluded");
    request("GET", diffPath).its("status").should("eq", 451);

    switchLicense("valid");
    request("GET", diffPath).its("status").should("eq", 200);
  });
});
