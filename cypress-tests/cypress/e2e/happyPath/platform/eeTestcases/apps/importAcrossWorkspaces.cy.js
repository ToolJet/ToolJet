import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { importSelectors } from "Selectors/platform/exportImport";
import { commonText } from "Texts/common";
import { exportAppModalText } from "Texts/platform/exportImport";
import { selectAppCardOption } from "Support/utils/common";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
  loginAsUser,
} from "Support/utils/platform/customGroupGranularAccess";

const data = {};

const appsInWorkspace = (workspaceId) =>
  cy
    .task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `SELECT name FROM apps WHERE organization_id='${workspaceId}';`,
    })
    .then((resp) => resp.rows.map((row) => row.name));

describe("Dashboard - import rules", () => {
  beforeEach(() => {
    data.appName = `${fake.companyName}-import-${Date.now()}`.replace(/[^A-Za-z0-9-]/g, "");
    data.sourceWorkspaceId = null;
    cy.exec("rm -rf ./cypress/downloads/*", { failOnNonZeroExit: false });
  });

  afterEach(() => {
    archiveSpecWorkspace();
    cy.then(() => data.sourceWorkspaceId && cy.apiArchiveWorkspace(data.sourceWorkspaceId));
  });

  it("should export an app from one workspace and import it into another through the dashboard [ATC-01]", () => {
    createSpecWorkspace("import-source");
    cy.then(() => {
      data.sourceWorkspaceId = Cypress.env("specWorkspaceId");
    });
    loginAsAdmin();
    cy.apiCreateApp(data.appName);
    cy.apiAddComponentToApp(data.appName, "text1", {}, "Text", "imported");
    cy.visit(`/${Cypress.env("workspaceSlug")}`);
    selectAppCardOption(data.appName, commonSelectors.appCardOptions(commonText.exportAppOption));
    cy.get(commonSelectors.buttonSelector(exportAppModalText.exportAll)).click();
    cy.exec("ls ./cypress/downloads/").its("stdout").should("contain", data.appName);
    cy.exec("ls ./cypress/downloads/").then((result) => {
      data.exportFile = `./cypress/downloads/${result.stdout.split("\n")[0]}`;
    });

    createSpecWorkspace("import-target");
    loginAsAdmin();
    cy.intercept("POST", "**/api/v2/resources/import*").as("importApp");
    cy.get(importSelectors.dropDownMenu).should("be.visible").click();
    cy.then(() => cy.get(importSelectors.importOptionInput).eq(0).selectFile(data.exportFile, { force: true }));
    cy.get(importSelectors.importAppButton).click();

    cy.wait("@importApp").then(({ request, response }) => {
      expect(response.statusCode).to.eq(201);
      expect(request.body.organization_id).to.eq(Cypress.env("specWorkspaceId"));
    });
    cy.then(() => appsInWorkspace(Cypress.env("specWorkspaceId"))).should("include", data.appName);
  });

  it("should hide import from a user without app create access and refuse the request [ATC-02]", () => {
    data.email = `no-import-${Date.now()}@example.com`;
    createSpecWorkspace("import-denied");
    loginAsAdmin();
    cy.then(() =>
      cy.apiFullUserOnboarding(fake.firstName, data.email, "end-user", "password", Cypress.env("workspaceSlug"))
    );
    loginAsUser(data.email);

    cy.get(importSelectors.dropDownMenu).should("not.exist");
    cy.get(commonSelectors.appCreateButton).should("not.exist");
    cy.fixture("templates/env_constants-export.json").then((appJson) =>
      cy.getAuthHeaders().then((headers) =>
        cy
          .request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/v2/resources/import`,
            headers,
            body: {
              organization_id: Cypress.env("specWorkspaceId"),
              app: [{ appName: `denied-${Date.now()}`, definition: appJson }],
              tooljet_version: appJson.tooljet_version,
            },
            failOnStatusCode: false,
          })
          .its("status")
          .should("eq", 403)
      )
    );
  });
});
