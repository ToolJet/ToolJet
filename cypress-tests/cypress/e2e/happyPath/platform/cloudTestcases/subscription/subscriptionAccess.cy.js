import { fake } from "Fixtures/fake";
import { cloudSubscriptionSelectors } from "Selectors/platform/cloudSubscription";
import { cloudSubscriptionText } from "Texts/platform/cloudSubscription";

describe("Cloud Subscription — Admin-only Access", { retries: 0 }, () => {
  let workspaceId;
  let adminEmail;

  const otherWorkspaceForbidden = "Access to the requested organization's data is forbidden";

  const expectForbidden = (path, targetWorkspaceId = workspaceId, message = cloudSubscriptionText.forbiddenMessage) => {
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "GET",
          url: `${Cypress.env("server_host")}/api/organization/payment/${targetWorkspaceId}/${path}`,
          headers,
          failOnStatusCode: false,
        })
        .then((response) => {
          expect(response.status, path).to.equal(403);
          expect(response.body.message).to.equal(message);
        })
    );
  };

  beforeEach(() => {
    adminEmail = `cloud-sub-acc-${Date.now()}@tooljet.test`;
    cy.apiCloudSignup({ email: adminEmail, name: fake.firstName }).then((signup) => {
      workspaceId = signup.workspaceId;
    });
  });

  [
    ["builder", "builder"],
    ["end user", "end-user"],
  ].forEach(([roleName, role]) => {
    it(`should keep a ${roleName} out of the subscription page and its APIs`, () => {
      const memberEmail = `${role}-${adminEmail}`;
      cy.apiFullUserOnboarding(fake.firstName, memberEmail, role, "password");
      cy.clearCookies();
      cy.apiLogin(memberEmail, "password", workspaceId);

      expectForbidden("plan");
      expectForbidden("invoice");

      cy.visit(cloudSubscriptionText.subscriptionPath(workspaceId));
      cy.location("pathname", { timeout: 60000 }).should("not.contain", "/settings/subscription");
      cy.get(cloudSubscriptionSelectors.subscriptionOverview).should("not.exist");
    });
  });

  it("should keep another workspace's admin out of this workspace's subscription APIs in both directions [ATC-65]", () => {
    const otherAdminEmail = `cloud-sub-acc-b-${Date.now()}@tooljet.test`;
    cy.clearCookies();
    cy.apiCloudSignup({ email: otherAdminEmail, name: fake.firstName }).then(({ workspaceId: otherWorkspaceId }) => {
      expectForbidden("plan", workspaceId, otherWorkspaceForbidden);
      expectForbidden("invoice", workspaceId, otherWorkspaceForbidden);

      cy.clearCookies();
      cy.apiLogin(adminEmail, "password", workspaceId);
      expectForbidden("plan", otherWorkspaceId, otherWorkspaceForbidden);
      expectForbidden("invoice", otherWorkspaceId, otherWorkspaceForbidden);
    });
  });
});
