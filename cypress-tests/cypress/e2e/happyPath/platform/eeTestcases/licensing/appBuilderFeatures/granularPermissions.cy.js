import { fake } from "Fixtures/fake";
import {
  PLAN_UPGRADE_MESSAGE,
  apiCreateLicenseTestApp,
  apiCreatePage,
  apiGetPermissionUsers,
  apiGetReleasedApp,
  apiPagePermission,
  apiPromoteAndRelease,
  openEditorPagesPanel,
  switchLicense,
  uuid,
  verifyHoverTooltip,
} from "Support/utils/platform/appBuilderLicense";

// Granular app permissions: restricting pages, queries and components to chosen users or groups
// (app.permissions.pages/query/component → appPermissionPages/Query/Component).
//
// What these tests pin down: the restriction rows are kept in the database, but they are
// NOT applied while the license is expired or the plan leaves the feature out. Every user
// with access to the app gets the restricted page. Restrictions apply again on renewal.
describe("App Builder license: granular page, query and component permissions", () => {
  const PAGE_PERMISSION_TOOLTIP =
    "You don't have access to page permissions. Upgrade your plan to access this feature.";
  const endUser = {
    name: fake.firstName,
    email: `license-end-user-${Date.now()}@example.com`,
  };
  let app; // released, with "Secret page" restricted to the admin
  let draftApp; // unreleased copy used for editor checks
  let secretPageId;

  const secretPageFor = (body) => body.pages.find((p) => p.id === secretPageId);

  const asEndUser = (fn) => {
    cy.apiLogout();
    cy.apiLogin(endUser.email, "password");
    fn();
    cy.apiLogout();
    cy.apiLogin();
  };

  before(() => {
    cy.apiLogin();
    switchLicense("valid");
    cy.apiFullUserOnboarding(endUser.name, endUser.email, "end-user");
    cy.apiLogin();

    apiCreateLicenseTestApp(`${fake.companyName}-permissions`).then((created) => {
      app = created;
      apiCreatePage(app, { name: "Secret page", index: 1 }).then((res) => {
        expect(res.status).to.eq(201);
        secretPageId = res.pageId;
      });
      apiGetPermissionUsers(app.appId).then((res) => {
        const admin = (res.body.users || res.body).find((u) => u.email === "dev@tooljet.io");
        apiPagePermission("POST", app.appId, secretPageId, { type: "SINGLE", users: [admin.id] }).then((perm) => {
          expect(perm.status, "restrict Secret page to the admin").to.eq(201);
        });
      });
      cy.then(() => apiPromoteAndRelease(app));
    });

    apiCreateLicenseTestApp(`${fake.companyName}-permissions-draft`).then((created) => {
      draftApp = created;
      apiCreatePage(draftApp, { name: "Other page", index: 1 }).its("status").should("eq", 201);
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

  it("restricts the page for other users on a paid license", () => {
    switchLicense("valid").then((access) => {
      expect(access.appPermissionPages).to.eq(true);
    });

    asEndUser(() => {
      apiGetReleasedApp(app.slug).then((res) => {
        expect(res.status).to.eq(200);
        expect(secretPageFor(res.body).restricted, "Secret page restricted for the end user").to.eq(true);
      });
    });

    openEditorPagesPanel(draftApp);
    cy.get("[data-cy='pages-name-other-page']").closest(".page-menu-item").realHover();
    cy.get("[data-cy='pages-name-other-page']")
      .closest(".page-menu-item")
      .find(".action-btn-wrapper .icon-btn")
      .last()
      .click({ force: true });
    cy.contains("button", "Page permission").should("be.enabled");
  });

  it("stops applying page restrictions once the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.appPermissionPages).to.eq(false);
    });

    asEndUser(() => {
      apiGetReleasedApp(app.slug).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.pages.map((p) => p.name)).to.include("Secret page");
        expect(secretPageFor(res.body).restricted, "restriction no longer applied").not.to.eq(true);
      });
    });

    // The restriction can't be read, changed or removed while expired.
    apiPagePermission("GET", app.appId, secretPageId).then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(PLAN_UPGRADE_MESSAGE);
    });
    apiPagePermission("DELETE", app.appId, secretPageId).then((res) => {
      expect(res.status).to.eq(451);
    });

    openEditorPagesPanel(draftApp);
    cy.get("[data-cy='pages-name-other-page']").closest(".page-menu-item").realHover();
    cy.get("[data-cy='pages-name-other-page']")
      .closest(".page-menu-item")
      .find(".action-btn-wrapper .icon-btn")
      .last()
      .click({ force: true });
    cy.contains("button", "Page permission").should("be.disabled");
    verifyHoverTooltip(cy.contains("button", "Page permission").find(".enterprise-feature"), PAGE_PERMISSION_TOOLTIP);
  });

  it("refuses query and component permission changes while the license is expired", () => {
    switchLicense("expired").then((access) => {
      expect(access.appPermissionQuery).to.eq(false);
      expect(access.appPermissionComponent).to.eq(false);
    });

    cy.getAuthHeaders().then((headers) => {
      ["queries", "components"].forEach((resource) => {
        cy.request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/app-permissions/${app.appId}/${resource}/${uuid()}`,
          headers,
          body: { type: "ALL" },
          failOnStatusCode: false,
        }).then((res) => {
          expect(res.status, `${resource} permission`).to.eq(451);
          expect(res.body.message).to.eq(PLAN_UPGRADE_MESSAGE);
        });
      });
    });
  });

  it("treats a paid plan without permissions the same as an expired license", () => {
    switchLicense("appBuilderFeaturesNotIncluded").then((access) => {
      expect(access.licenseStatus.isExpired).to.eq(false);
      expect(access.appPermissionPages).to.eq(false);
    });

    asEndUser(() => {
      apiGetReleasedApp(app.slug).then((res) => {
        expect(secretPageFor(res.body).restricted).not.to.eq(true);
      });
    });
    apiPagePermission("GET", app.appId, secretPageId).its("status").should("eq", 451);
  });

  it("applies the kept restriction again after renewal", () => {
    switchLicense("expired");
    switchLicense("valid");

    apiPagePermission("GET", app.appId, secretPageId).then((res) => {
      expect(res.status).to.eq(200);
    });
    asEndUser(() => {
      apiGetReleasedApp(app.slug).then((res) => {
        expect(secretPageFor(res.body).restricted).to.eq(true);
      });
    });
  });
});
