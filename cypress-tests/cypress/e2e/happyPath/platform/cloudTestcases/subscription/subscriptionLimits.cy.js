import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { licenseSelectors } from "Selectors/platform/license";
import { cloudSubscriptionSelectors } from "Selectors/platform/cloudSubscription";
import { cloudSubscriptionText } from "Texts/platform/cloudSubscription";
import {
  openSubscriptionPage,
  stubCurrentSubscription,
  verifyLimit,
  verifyPlanTag,
} from "Support/utils/platform/cloudSubscription";

describe("Cloud Subscription — Subscription Limits", { retries: 0 }, () => {
  const { limitLabels } = cloudSubscriptionText;
  let workspaceId;
  let email;

  beforeEach(() => {
    email = `cloud-sub-lim-${Date.now()}@tooljet.test`;
    cy.apiCloudSignup({ email, name: fake.firstName }).then((signup) => {
      workspaceId = signup.workspaceId;
    });
  });

  it("should show the trial limits with the workspace's current usage [ATC-56]", () => {
    const appName = `cloud-sub-app-${Date.now()}`;
    cy.apiCreateApp(appName);

    // The counts shown below must agree with what the Users and Apps pages list.
    cy.apiGetUserDetails().then((res) => {
      const users = (res?.body ?? res).users || [];
      expect(users.map((user) => user.email), "users listed").to.deep.equal([email]);
    });
    cy.visit(`/${workspaceId}`);
    cy.get(commonSelectors.appCard(appName)).should("be.visible");

    stubCurrentSubscription();
    openSubscriptionPage(workspaceId);

    cy.get(cloudSubscriptionSelectors.subscriptionLimitsLabel).should("have.text", cloudSubscriptionText.subscriptionLimits);
    verifyLimit(limitLabels.totalUsers, "1/52");
    verifyLimit(limitLabels.builders, "1/2");
    verifyLimit(limitLabels.endUsers, "0/50");
    verifyLimit(limitLabels.apps, "1/10");
    verifyLimit(limitLabels.tables, "0/10");
    verifyLimit(limitLabels.rows, "0/500");
    cy.get(cloudSubscriptionSelectors.exceedingLimitError).should("not.exist");
  });

  // Free allows 2 builders on lts-3.21; three builders added on Team are over that once Team lapses.
  it("should flag a limit the workspace is already over with Exceeding Limit [ATC-57]", () => {
    cy.apiSetCloudPlan("team", { workspaceId });
    ["one", "two"].forEach((suffix) => {
      cy.apiFullUserOnboarding(fake.firstName, `builder-${suffix}-${email}`, "builder", "password");
      // Onboarding the invitee swaps the session cookie; log the admin back in.
      cy.clearCookies();
      cy.apiLogin(email, "password", workspaceId);
    });
    cy.apiSetCloudPlan("team", { workspaceId, expiryDays: -10, graceDays: 5, wait: false });
    cy.waitForCloudPlan("basic", workspaceId);

    stubCurrentSubscription();
    openSubscriptionPage(workspaceId);
    verifyPlanTag(cloudSubscriptionText.planTags.basic);
    verifyLimit(limitLabels.builders, "3/2");
    cy.get(licenseSelectors.inputField(limitLabels.builders))
      .should("have.class", cloudSubscriptionSelectors.limitErrorBorderClass)
      .next(cloudSubscriptionSelectors.exceedingLimitError)
      .should("have.text", cloudSubscriptionText.exceedingLimit);
    cy.get(cloudSubscriptionSelectors.exceedingLimitError).should("have.length", 1);
    verifyLimit(limitLabels.endUsers, "0/50");
  });

  it("should show Unlimited for the uncapped Team plan limits", () => {
    cy.apiSetCloudPlan("team", { workspaceId });
    stubCurrentSubscription({ plan: "team", quantity: 3, subscriptionType: "yearly" });
    openSubscriptionPage(workspaceId);

    [limitLabels.totalUsers, limitLabels.builders, limitLabels.endUsers, limitLabels.apps, limitLabels.tables].forEach(
      (label) => verifyLimit(label, cloudSubscriptionText.unlimited)
    );
  });
});
