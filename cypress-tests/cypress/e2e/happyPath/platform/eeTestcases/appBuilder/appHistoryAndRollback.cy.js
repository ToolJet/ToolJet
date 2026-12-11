import { fake } from "Fixtures/fake";
import { commonSelectors, commonWidgetSelector } from "Selectors/common";
import { sanitize } from "Support/utils/common";

const history = {
  sidebarButton: '[data-cy="left-sidebar-app-history-button"]',
  entry: ".history-entry",
  entryName: ".history-entry .entry-name",
  entryOptions: ".entry-option-btn",
  restoreOption: '[data-cy="app-history-restore"]',
  restoreConfirm: ".action-btn-history-restore-modal",
};
const versionSwitcher = '[data-cy="version-switcher-button"]';
const releaseButton = '[data-cy="button-release"]';
const data = {};

const api = (method, path, body) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({ method, url: `${Cypress.env("server_host")}${path}`, headers, body, failOnStatusCode: false })
  );

const historyEntries = (versionId) =>
  api("GET", `/api/app-history/apps/versions/${versionId}?page=0&limit=20`).then((res) => {
    expect(res.status).to.eq(200);
    return res.body.entries;
  });

// History is written in the background, so wait until the expected number of entries exists.
const waitForHistory = (versionId, count, attempt = 0) =>
  historyEntries(versionId).then((entries) => {
    if (entries.length >= count || attempt >= 15) return entries;
    cy.wait(2000);
    return waitForHistory(versionId, count, attempt + 1);
  });

const openEditor = (widget = "text1") =>
  cy.openApp("", Cypress.env("workspaceId"), Cypress.env("appId"), commonWidgetSelector.draggableWidget(widget));

const promoteToProduction = () =>
  cy.apiPromoteAppVersion().then(() => cy.apiPromoteAppVersion(Cypress.env("stagingEnvId")));

describe("App builder - release an older version and app history", () => {
  beforeEach(() => {
    data.appName = `${fake.companyName}-history-${Date.now()}`;
    cy.apiLogin();
    cy.apiCreateApp(data.appName);
    cy.apiAddComponentToApp(data.appName, "text1", {}, "Text", "first text");
    openEditor();
    cy.then(() => {
      data.appId = Cypress.env("appId");
      data.v1Id = Cypress.env("editingVersionId");
    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.apiDeleteApp(data.appId);
  });

  it("should release an older version and serve it on the released link [ATC-01]", () => {
    cy.apiPublishDraftVersion("v1");
    promoteToProduction();
    cy.apiReleaseApp(data.appName);

    cy.then(() => cy.apiCreateAppVersion(data.appId, "v2", data.v1Id)).then((version) => {
      data.v2Id = version.id;
      Cypress.env("editingVersionId", version.id);
    });
    cy.apiAddComponentToApp(data.appName, "text2", { desktop: { top: 150 }, mobile: { top: 150 } }, "Text", "second text");
    cy.then(() => cy.apiSaveAppVersion(data.appId, data.v2Id, "v2"));
    promoteToProduction();
    cy.apiReleaseApp(data.appName);

    cy.intercept("PUT", "**/api/apps/*/release").as("releaseVersion");
    openEditor();
    cy.get(versionSwitcher).click();
    cy.get('[data-cy="v1-version-name"]').click();
    cy.get(releaseButton).should("be.enabled").click();
    cy.get(commonSelectors.yesButton).click();

    cy.wait("@releaseVersion").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.versionToBeReleased).to.eq(data.v1Id);
    });
    cy.then(() => api("GET", `/api/apps/${data.appId}`))
      .its("body.current_version_id")
      .should("eq", data.v1Id);
    cy.then(() => cy.visit(`/applications/${data.appId}`));
    cy.get(commonWidgetSelector.draggableWidget("text1")).should("be.visible");
    cy.get(commonWidgetSelector.draggableWidget("text2")).should("not.exist");
  });

  it("should list the changes made in app history [ATC-02]", () => {
    cy.apiAddComponentToApp(data.appName, "text2", { desktop: { top: 150 }, mobile: { top: 150 } }, "Text", "second text");
    cy.intercept("GET", "**/api/app-history/apps/versions/*").as("history");
    openEditor();

    cy.get(history.sidebarButton).click();
    cy.wait("@history").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body.entries.length).to.be.greaterThan(0);
    });
    cy.then(() => waitForHistory(data.v1Id, 2)).then((entries) => {
      expect(entries.length).to.be.gte(2);
      cy.get(history.entry).should("have.length.gte", 2);
      cy.get(history.entryName).first().should("contain.text", "Current version");
    });
  });

  it("should restore the app to an earlier point in history [ATC-03]", () => {
    cy.apiAddComponentToApp(data.appName, "text2", { desktop: { top: 150 }, mobile: { top: 150 } }, "Text", "second text");
    cy.then(() => waitForHistory(data.v1Id, 2));
    cy.intercept("POST", "**/api/app-history/*/restore").as("restore");
    openEditor("text2");

    cy.get(history.sidebarButton).click();
    cy.get(history.entry).eq(1).realHover();
    cy.get(history.entry).eq(1).find(history.entryOptions).click({ force: true });
    cy.get(history.restoreOption).click();
    cy.get(history.restoreConfirm).click();

    cy.wait("@restore").then(({ response }) => {
      expect(response.statusCode).to.be.oneOf([200, 201]);
      expect(response.body.success).to.eq(true);
    });
    openEditor();
    cy.get(commonWidgetSelector.draggableWidget("text2")).should("not.exist");
    cy.then(() =>
      cy.task("dbConnection", {
        dbconfig: Cypress.env("app_db"),
        sql: `SELECT count(*)::int AS n FROM components c JOIN pages p ON p.id = c.page_id WHERE p.app_version_id='${data.v1Id}' AND c.name='text2';`,
      })
    ).then((resp) => expect(resp.rows[0].n).to.eq(0));
  });

  it("should refuse a history restore from a user without edit access [ATC-04]", () => {
    data.endUserEmail = `history-viewer-${Date.now()}@example.com`;
    cy.apiAddComponentToApp(data.appName, "text2", { desktop: { top: 150 }, mobile: { top: 150 } }, "Text", "second text");
    cy.then(() => waitForHistory(data.v1Id, 2)).then((entries) => {
      data.historyId = entries[entries.length - 1].id;
    });
    cy.apiFullUserOnboarding(sanitize(fake.firstName), data.endUserEmail, "end-user");
    cy.apiLogout();
    cy.apiLogin(data.endUserEmail, "password");

    cy.then(() => api("POST", `/api/app-history/${data.historyId}/restore`))
      .its("status")
      .should("eq", 403);
    cy.apiLogout();
  });
});
