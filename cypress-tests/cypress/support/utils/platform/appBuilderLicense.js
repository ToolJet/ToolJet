// Helpers for the App Builder license-gating specs
// (cypress/e2e/happyPath/platform/eeTestcases/licensing/appBuilderFeatures/).
//
// License keys come from Cypress.env("license_keys"):
//   valid                          paid Enterprise, every App Builder feature on
//   expired                        same terms, past expiry → server falls back to the Free plan terms
//   appBuilderFeaturesNotIncluded  valid paid key whose plan leaves the App Builder add-ons out
//   pageLimits                     valid paid key with 3 pages and 2 page groups per app

const host = () => Cypress.env("server_host");

export const PLAN_UPGRADE_MESSAGE =
  "Oops! Your current plan doesn't have access to this feature. Please upgrade your plan now to use this.";

export const uuid = () =>
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16)
  );

const request = (method, path, body, options = {}) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method,
      url: `${host()}/api${path}`,
      headers,
      body,
      failOnStatusCode: false,
      ...options,
    })
  );

/** Switches the instance license and reloads the editor/viewer feature flags on the next visit. */
export const switchLicense = (keyType) => {
  cy.apiUpdateLicense(keyType);
  return request("GET", "/license/access").then((res) => {
    expect(res.status).to.eq(200);
    return res.body;
  });
};

/** Creates an app and returns { appId, versionId, homePageId, environmentId, slug }. */
export const apiCreateLicenseTestApp = (appName) => {
  cy.apiCreateApp(appName);
  return cy.then(() => {
    const appId = Cypress.env("appId");
    const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return request("PUT", `/apps/${appId}`, { app: { slug } })
      .then(() => request("GET", `/apps/${appId}`))
      .then((res) => {
        expect(res.status).to.eq(200);
        const app = {
          appId,
          slug,
          versionId: res.body.editing_version.id,
          environmentId: res.body.editing_version.current_environment_id,
          homePageId: res.body.pages[0].id,
        };
        Cypress.env("editingVersionId", app.versionId);
        return app;
      });
  });
};

export const apiGetEditorApp = (appId) => request("GET", `/apps/${appId}`);

export const apiGetReleasedApp = (slug) => request("GET", `/apps/slugs/${slug}`);

export const apiCreatePage = (app, { name, id = uuid(), index = 1, isPageGroup = false, ...extra }) =>
  request("POST", `/v2/apps/${app.appId}/versions/${app.versionId}/pages`, {
    id,
    name,
    handle: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    index,
    ...(isPageGroup ? { isPageGroup: true, icon: "IconFolder" } : {}),
    ...extra,
  }).then((res) => ({ ...res, pageId: id }));

/** Moves pages into page groups. `layout` maps pageId → { index, pageGroupId? }. */
export const apiReorderPages = (app, layout) =>
  request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}/pages/reorder`, { diff: layout }).then(
    (res) => {
      expect(res.status, "reorder pages").to.eq(200);
      return res;
    }
  );

export const apiDeletePageGroup = (app, pageId, deleteAssociatedPages = false) =>
  request("DELETE", `/v2/apps/${app.appId}/versions/${app.versionId}/pages`, { pageId, deleteAssociatedPages });

export const apiUpdatePage = (app, pageId, diff) =>
  request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}/pages`, { pageId, diff }).then((res) => {
    expect(res.status, "update page").to.be.oneOf([200, 201, 204]);
    return res;
  });

export const apiUpdatePageSettings = (app, properties) =>
  request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}/page_settings`, {
    pageSettings: { properties },
  }).then((res) => {
    expect(res.status, "update page settings").to.be.oneOf([200, 201, 204]);
    return res;
  });

export const apiUpdateGlobalSettings = (app, globalSettings) =>
  request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}/global_settings`, { globalSettings }).then(
    (res) => {
      expect(res.status, "update global settings").to.be.oneOf([200, 201, 204]);
      return res;
    }
  );

/** Saves the draft, promotes it development → staging → production, then releases it. Needs multi-environment. */
export const apiPromoteAndRelease = (app) =>
  request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}`, { name: "v1", status: "PUBLISHED" })
    .then((res) => expect(res.status, "save version").to.be.oneOf([200, 201, 204]))
    .then(() => request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}/promote`, { currentEnvironmentId: app.environmentId }))
    .then((res) => {
      expect(res.status, "promote to staging").to.eq(200);
      return request("PUT", `/v2/apps/${app.appId}/versions/${app.versionId}/promote`, {
        currentEnvironmentId: res.body.editorEnvironment.id,
      });
    })
    .then((res) => {
      expect(res.status, "promote to production").to.eq(200);
      return request("PUT", `/apps/${app.appId}/release`, { versionToBeReleased: app.versionId });
    })
    .then((res) => {
      expect(res.status, "release").to.eq(200);
      return res;
    });

export const apiRelease = (app) => request("PUT", `/apps/${app.appId}/release`, { versionToBeReleased: app.versionId });

export const apiGetPermissionUsers = (appId) => request("GET", `/app-permissions/${appId}/pages/users`);

export const apiPagePermission = (method, appId, pageId, body) =>
  request(method, `/app-permissions/${appId}/pages/${pageId}`, body);

export const apiSaveCustomStyles = (styles) => request("POST", "/custom-styles", { styles });

export const apiGetCustomStylesForApp = () => request("GET", "/custom-styles/app");

/** Names of the pages in an app response; groups get a "[group]" suffix. */
export const pageNames = (body) => body.pages.map((p) => (p.isPageGroup ? `${p.name} [group]` : p.name));

/** Opens the app in the editor and the right-sidebar Pages panel. */
export const openEditorPagesPanel = (app) => {
  cy.openApp("", Cypress.env("workspaceId"), app.appId, "[data-cy='right-sidebar-page-settings-button']");
  cy.get("[data-cy='right-sidebar-page-settings-button']").click();
  cy.get(".pages-settings").should("be.visible");
};

/** Opens the "⋮" menu next to "New page" in the Pages panel. */
export const openAddPageMenu = () => {
  cy.get(".more-page-opts").first().click();
  cy.get(".add-new-page-options").should("be.visible");
};

export const addNavGroupButton = () => cy.contains(".add-new-page-options button", "Add nav group");

/**
 * Visits the released app. The viewer may serve the definition from its IndexedDB cache
 * (keyed by the server's appDataRevision, which includes the license fields), so this waits
 * on the access check that every visit makes rather than on /apps/slugs.
 */
export const visitReleasedApp = (slug) => {
  cy.intercept({ method: "GET", pathname: `/api/apps/validate-released-app-access/${slug}` }).as(
    "releasedAppAccess"
  );
  cy.visit(`/applications/${slug}`);
  cy.wait("@releasedAppAccess");
  cy.get(".canvas-container, [data-cy='viewer-page-logo'], .navigation-area", { timeout: 30000 }).should("exist");
};

/** Hovers the element and asserts a tooltip with the given text appears. */
export const verifyHoverTooltip = (subject, text) => {
  subject.trigger("mouseover", { force: true });
  cy.contains(".tooltip", text).should("be.visible");
  subject.trigger("mouseout", { force: true });
};
