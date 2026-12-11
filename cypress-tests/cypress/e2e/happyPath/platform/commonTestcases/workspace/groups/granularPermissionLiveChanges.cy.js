import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { apiCreateGroup, apiAddUserToGroup } from "Support/utils/manageGroups";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
  loginAsUser,
} from "Support/utils/platform/customGroupGranularAccess";

const data = {};

// Sent with the admin's saved cookie, so the browser keeps the member's session.
const asAdmin = (method, path, body) =>
  cy.request({
    method,
    url: `${Cypress.env("server_host")}${path}`,
    headers: data.adminHeaders,
    body,
  });

const grantApps = ({ isAll, appIds = [] }) =>
  asAdmin("POST", `/api/v2/group-permissions/${data.groupId}/granular-permissions/app`, {
    name: "Apps",
    type: "app",
    groupId: data.groupId,
    isAll,
    createResourcePermissionObject: {
      canEdit: false,
      canView: true,
      hideFromDashboard: false,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: true,
      canAccessReleased: true,
      resourcesToAdd: isAll ? [] : appIds.map((appId) => ({ appId })),
    },
  }).its("status").should("eq", 201);

const appGrant = () =>
  asAdmin("GET", `/api/v2/group-permissions/${data.groupId}/granular-permissions`).then(
    (res) => res.body.find((permission) => permission.type === "app")
  );

const memberAppNames = () =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({ url: `${Cypress.env("server_host")}/api/apps?page=1&type=front-end`, headers })
      .then((res) => {
        expect(res.status).to.eq(200);
        return res.body.apps.map((app) => app.name);
      })
  );

const reloadDashboard = () => {
  cy.visit(`/${Cypress.env("workspaceSlug")}`);
  cy.get(commonSelectors.homePageLogo, { timeout: 30000 }).should("be.visible");
};

// The member stays signed in while an admin changes the group's app grant.
describe("Groups - granular permission changes reach a signed-in member", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.email = `granular-live-${stamp}@example.com`;
    data.groupName = `live-${stamp}`;
    data.appOne = `${fake.companyName}-one-${stamp}`;
    data.appTwo = `${fake.companyName}-two-${stamp}`;

    createSpecWorkspace("granular-live");
    cy.then(() =>
      cy.apiFullUserOnboarding(
        fake.firstName,
        data.email,
        "end-user",
        "password",
        Cypress.env("workspaceSlug")
      )
    );
    loginAsAdmin();
    cy.apiDeleteGranularPermission("end-user", []);
    cy.apiCreateApp(data.appOne).then(() => {
      data.appOneId = Cypress.env("appId");
    });
    cy.apiCreateApp(data.appTwo).then(() => {
      data.appTwoId = Cypress.env("appId");
    });
    apiCreateGroup(data.groupName).then((groupId) => {
      data.groupId = groupId;
      apiAddUserToGroup(groupId, data.email);
    });
    cy.getAuthHeaders().then((headers) => {
      data.adminHeaders = headers;
    });
  });

  afterEach(() => {
    archiveSpecWorkspace();
  });

  it("should show an app as soon as the member's group is granted it [ATC-01]", () => {
    loginAsUser(data.email);
    cy.get(commonSelectors.appCard(data.appOne)).should("not.exist");
    memberAppNames().should("not.include", data.appOne);

    grantApps({ isAll: false, appIds: [data.appOneId] });

    reloadDashboard();
    cy.get(commonSelectors.appCard(data.appOne)).should("be.visible");
    memberAppNames().should("include", data.appOne);
  });

  it("should remove an app as soon as the group's grant is deleted [ATC-02]", () => {
    grantApps({ isAll: false, appIds: [data.appOneId] });
    loginAsUser(data.email);
    cy.get(commonSelectors.appCard(data.appOne)).should("be.visible");

    appGrant().then((grant) =>
      asAdmin("DELETE", `/api/v2/group-permissions/granular-permissions/app/${grant.id}`)
        .its("status")
        .should("eq", 200)
    );

    reloadDashboard();
    cy.get(commonSelectors.appCard(data.appOne)).should("not.exist");
    memberAppNames().should("not.include", data.appOne);
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          url: `${Cypress.env("server_host")}/api/apps/${data.appOneId}`,
          headers,
          failOnStatusCode: false,
        })
        .its("status")
        .should("eq", 403)
    );
  });

  it("should hide unlisted apps when the grant moves from all apps to chosen apps [ATC-03]", () => {
    grantApps({ isAll: true });
    loginAsUser(data.email);
    cy.get(commonSelectors.appCard(data.appOne)).should("be.visible");
    cy.get(commonSelectors.appCard(data.appTwo)).should("be.visible");

    appGrant().then((grant) =>
      asAdmin("PUT", `/api/v2/group-permissions/granular-permissions/app/${grant.id}`, {
        isAll: false,
        resourcesToAdd: [{ appId: data.appOneId }],
      })
        .its("status")
        .should("eq", 200)
    );

    reloadDashboard();
    cy.get(commonSelectors.appCard(data.appOne)).should("be.visible");
    cy.get(commonSelectors.appCard(data.appTwo)).should("not.exist");
    memberAppNames().then((names) => {
      expect(names).to.include(data.appOne);
      expect(names).to.not.include(data.appTwo);
    });
  });
});
