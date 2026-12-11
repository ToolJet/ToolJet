import { fake } from "Fixtures/fake";
import { cloudSubscriptionSelectors } from "Selectors/platform/cloudSubscription";
import { cloudSubscriptionText } from "Texts/platform/cloudSubscription";

describe("Cloud Subscription — Admin-only Access", { retries: 0 }, () => {
  let workspaceId;
  let adminEmail;

  const expectForbidden = (path) => {
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "GET",
          url: `${Cypress.env("server_host")}/api/organization/payment/${workspaceId}/${path}`,
          headers,
          failOnStatusCode: false,
        })
        .then((response) => {
          expect(response.status, path).to.equal(403);
          expect(response.body.message).to.equal(cloudSubscriptionText.forbiddenMessage);
        })
    );
  };

  const paymentWrites = () => [
    ["POST", `${workspaceId}/proration`, { planId: "team", quantity: 1 }],
    ["POST", `${workspaceId}/portal-link`, {}],
    ["PUT", `${workspaceId}/subscription`, { planId: "team" }],
    ["PUT", `${workspaceId}/invoice/in_test`, {}],
    ["POST", `${workspaceId}/top-up`, { organizationId: workspaceId, amount: 10 }],
    ["POST", "redirect", { organizationId: workspaceId, planId: "team" }],
  ];

  const expectWritesForbidden = () =>
    cy.getAuthHeaders().then((headers) =>
      paymentWrites().forEach(([method, path, body]) =>
        cy
          .request({
            method,
            url: `${Cypress.env("server_host")}/api/organization/payment/${path}`,
            headers,
            body,
            failOnStatusCode: false,
          })
          .its("status")
          .should((status) => expect(status, `${method} ${path}`).to.equal(403))
      )
    );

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
      expectWritesForbidden();

      cy.visit(cloudSubscriptionText.subscriptionPath(workspaceId));
      cy.location("pathname", { timeout: 60000 }).should("not.contain", "/settings/subscription");
      cy.get(cloudSubscriptionSelectors.subscriptionOverview).should("not.exist");
    });
  });

  it("should refuse every payment request from the admin of another workspace", () => {
    const otherAdminEmail = `other-${adminEmail}`;
    cy.clearCookies();
    cy.apiCloudSignup({ email: otherAdminEmail, name: fake.firstName }).then((other) => {
      cy.clearCookies();
      cy.apiLogin(otherAdminEmail, "password", other.workspaceId);
    });

    expectForbidden("plan");
    expectForbidden("invoice");
    expectWritesForbidden();
  });

  it("should refuse a payment webhook that carries no signature", () => {
    cy.clearCookies();
    cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/organization/payment/webhooks`,
      body: { type: "invoice.paid", data: { object: { customer: "cus_unsigned" } } },
      failOnStatusCode: false,
    }).then((res) => {
      expect(res.status).to.eq(403);
      expect(JSON.stringify(res.body)).to.include("Forbidden");
    });
  });
});
