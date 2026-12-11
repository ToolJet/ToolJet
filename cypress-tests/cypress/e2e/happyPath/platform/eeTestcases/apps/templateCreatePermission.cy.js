import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { importSelectors } from "Selectors/platform/exportImport";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
  loginAsUser,
} from "Support/utils/platform/customGroupGranularAccess";

const data = {};

describe("Dashboard - templates without create access", () => {
  beforeEach(() => {
    data.email = `no-template-${Date.now()}@example.com`;
    createSpecWorkspace("template-denied");
    loginAsAdmin();
    cy.then(() =>
      cy.apiFullUserOnboarding(fake.firstName, data.email, "end-user", "password", Cypress.env("workspaceSlug"))
    );
  });

  afterEach(() => {
    archiveSpecWorkspace();
  });

  it("should not offer templates to a user without app create access and refuse the request [ATC-01]", () => {
    loginAsUser(data.email);

    cy.get(importSelectors.dropDownMenu).should("not.exist");
    cy.get(commonSelectors.chooseFromTemplateButton).should("not.exist");
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/library_apps`,
          headers,
          body: { identifier: "major-incident-management", appName: `denied-${Date.now()}` },
          failOnStatusCode: false,
        })
        .its("status")
        .should("eq", 403)
    );
  });
});
