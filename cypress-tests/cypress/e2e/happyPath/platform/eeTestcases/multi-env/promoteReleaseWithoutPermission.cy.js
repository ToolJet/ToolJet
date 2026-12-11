import { fake } from "Fixtures/fake";
import { commonEeSelectors } from "Selectors/platform/eeCommon";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
  loginAsUser,
  openAppAsBuilder,
} from "Support/utils/platform/customGroupGranularAccess";

const data = {};

const asCurrentUser = (method, path, body) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method,
      url: `${Cypress.env("server_host")}${path}`,
      headers,
      body,
      failOnStatusCode: false,
    })
  );

// An admin unticks promote and release on the builder group, the only group the member is in.
const removePromoteAndRelease = () =>
  cy.apiGetGroupId("builder").then((groupId) =>
    asCurrentUser("PUT", `/api/v2/group-permissions/${groupId}`, {
      appPromote: false,
      appRelease: false,
    })
      .its("status")
      .should("eq", 200)
  );

describe("Multi-environment - promote and release without the permission", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.email = `no-promote-${stamp}@example.com`;
    data.appName = `${fake.companyName}-promote-${stamp}`;

    createSpecWorkspace("no-promote");
    cy.then(() =>
      cy.apiFullUserOnboarding(fake.firstName, data.email, "builder", "password", Cypress.env("workspaceSlug"))
    );
    loginAsAdmin();
    removePromoteAndRelease();

    cy.apiCreateApp(data.appName);
    cy.apiAddComponentToApp(data.appName, "text1", {}, "Text", "promote");
    cy.then(() => {
      data.appId = Cypress.env("appId");
      openAppAsBuilder(data.appId);
    });
    cy.apiPublishDraftVersion("v1").then(() => {
      data.versionId = Cypress.env("editingVersionId");
    });
  });

  afterEach(() => {
    archiveSpecWorkspace();
  });

  it("should disable promote for a builder without the promote permission and refuse the request [ATC-01]", () => {
    cy.then(() => {
      data.devEnvId = Cypress.env("environmentId");
    });
    loginAsUser(data.email);
    cy.then(() => openAppAsBuilder(data.appId));

    cy.get(commonEeSelectors.promoteButton, { timeout: 15000 }).should("be.disabled");
    cy.then(() =>
      asCurrentUser("PUT", `/api/v2/apps/${data.appId}/versions/${data.versionId}/promote`, {
        currentEnvironmentId: data.devEnvId,
      })
    )
      .its("status")
      .should("eq", 403);
  });

  it("should disable release for a builder without the release permission and refuse the request [ATC-02]", () => {
    cy.apiPromoteAppVersion().then(() => {
      cy.apiPromoteAppVersion(Cypress.env("stagingEnvId"));
    });
    loginAsUser(data.email);
    cy.then(() => openAppAsBuilder(data.appId));

    cy.get('[data-cy="button-release"]', { timeout: 15000 }).should("be.disabled");
    cy.then(() =>
      asCurrentUser("PUT", `/api/apps/${data.appId}/release`, { versionToBeReleased: data.versionId })
    )
      .its("status")
      .should("eq", 403);
  });
});
