import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { commonText } from "Texts/common";
import { selectAppCardOption, viewAppCardOptions } from "Support/utils/common";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
  loginAsUser,
} from "Support/utils/platform/customGroupGranularAccess";

const data = {};

const appCount = (appId) =>
  cy
    .task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `SELECT count(*)::int AS n FROM apps WHERE id='${appId}';`,
    })
    .then((resp) => resp.rows[0].n);

describe("Dashboard - delete an app", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.appName = `${fake.companyName}-delete-${stamp}`;
    data.email = `no-delete-${stamp}@example.com`;
    createSpecWorkspace("app-delete");
    loginAsAdmin();
    cy.apiCreateApp(data.appName).then(() => {
      data.appId = Cypress.env("appId");
    });
  });

  afterEach(() => {
    archiveSpecWorkspace();
  });

  it("should let the owner delete an app from its card [ATC-01]", () => {
    cy.intercept("DELETE", "**/api/apps/*").as("deleteApp");
    cy.visit(`/${Cypress.env("workspaceSlug")}`);

    selectAppCardOption(data.appName, commonSelectors.appCardOptions(commonText.deleteAppOption));
    cy.get(commonSelectors.modalMessage).should("have.text", commonText.deleteAppModalMessage(data.appName));
    cy.get(commonSelectors.yesButton).click();

    cy.wait("@deleteApp").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.url).to.include(data.appId);
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", commonText.appDeletedToast);
    cy.get(commonSelectors.appCard(data.appName)).should("not.exist");
    cy.then(() => appCount(data.appId)).should("eq", 0);
  });

  it("should hide delete from a builder without delete access and refuse the request [ATC-02]", () => {
    cy.apiUpdateGroupPermission("builder", { appDelete: false });
    cy.then(() =>
      cy.apiFullUserOnboarding(fake.firstName, data.email, "builder", "password", Cypress.env("workspaceSlug"))
    );
    loginAsUser(data.email);

    viewAppCardOptions(data.appName);
    cy.get(commonSelectors.appCardOptions(commonText.deleteAppOption)).should("not.exist");

    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "DELETE",
          url: `${Cypress.env("server_host")}/api/apps/${data.appId}`,
          headers,
          failOnStatusCode: false,
        })
        .its("status")
        .should("eq", 403)
    );
    cy.then(() => appCount(data.appId)).should("eq", 1);
  });
});
