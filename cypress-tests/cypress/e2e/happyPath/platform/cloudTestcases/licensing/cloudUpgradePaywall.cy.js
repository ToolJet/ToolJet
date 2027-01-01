import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { licenseSelectors } from "Selectors/platform/license";
import { cloudLicenseSelectors } from "Selectors/platform/cloudLicense";
import { cloudLicenseText } from "Texts/platform/cloudLicense";
import {
  closeUpgradePlanModal,
  navBarLicenseButton,
  verifyLimitBanner,
  verifyUpgradePlanModal,
} from "Support/utils/license";
import {
  apiCreateAppWithQuery,
  verifyQueryRunAllowed,
  visitReleasedAppAndCaptureQueryRun,
} from "Support/utils/platform/dataSourceFolders";

const serverRequest = (method, path, body) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method,
      url: `${Cypress.env("server_host")}/api/${path}`,
      headers,
      body,
      failOnStatusCode: false,
      log: false,
    })
  );

const createApp = (name) =>
  serverRequest("POST", "apps", { type: "front-end", name, creation_mode: "DEFAULT" }).then(
    (response) => {
      expect(response.status).to.equal(201);
      return response.body;
    }
  );

const releaseApp = (appId) =>
  serverRequest("GET", `apps/${appId}`).then(({ body }) =>
    serverRequest("PUT", `apps/${appId}/release`, {
      versionToBeReleased: body.editing_version.id,
    }).its("status").should("equal", 200)
  );

const validatePublicAppLoggedOut = (slug) =>
  cy.request({
    url: `${Cypress.env("server_host")}/api/apps/validate-released-app-access/${slug}`,
    failOnStatusCode: false,
    log: false,
  });

// Promotion is skipped when the plan has no multi-environment (release from development).
const releaseAppWithQuery = (appName, workspaceId) => {
  const queryName = "planDropQuery";
  return cy
    .apiCreateGlobalDataSource(`${appName}-ds`)
    .then((dataSourceId) => apiCreateAppWithQuery(appName, dataSourceId, queryName, true))
    .then(({ appId, versionId }) => {
      cy.apiSaveAppVersion(appId, versionId, "v1");
      cy.apiGetLicenseAccess(workspaceId).then((access) => {
        if (access.multiEnvironment) {
          cy.apiPromoteAppVersion(Cypress.env("environmentId"), appId);
          cy.then(() => cy.apiPromoteAppVersion(Cypress.env("stagingEnvId"), appId));
        }
      });
      cy.apiReleaseApp(appName);
      cy.apiAddAppSlug(appName, appName);
    });
};

const openReleasedAppAsEndUser = (email, password, workspaceId, slug) => {
  cy.clearCookies();
  cy.apiLogin(email, password, workspaceId);
  visitReleasedAppAndCaptureQueryRun(slug).then(verifyQueryRunAllowed);
  cy.location("pathname").should("equal", `/applications/${slug}`);
  cy.get(commonSelectors.modalHeader).should("not.exist");
};

describe("Cloud Licensing — Upgrade Paywall", { retries: 0 }, () => {
  const password = "password";
  let signup;
  let adminEmail;

  beforeEach(() => {
    adminEmail = `cloud-paywall-${Date.now()}@tooljet.test`;
    cy.apiCloudSignup({ email: adminEmail, password, name: fake.firstName }).then((result) => {
      signup = result;
    });
  });

  it("should send the admin to the subscription page from the Paid feature pill", () => {
    cy.apiSetCloudPlan("basic", { workspaceId: signup.workspaceId });
    cy.visit(`/${signup.workspaceSlug}/audit-logs`);

    cy.get('[role="dialog"]').should("be.visible");
    cy.contains('[role="dialog"] button', "Cancel").click();
    cy.get('[role="dialog"]').should("not.exist");
    cy.get(licenseSelectors.paidFeatureButton).first().should("be.visible").click();
    cy.location().should((location) => {
      expect(location.pathname).to.contain("/settings/subscription");
      expect(location.search).to.contain("currentTab=upgradePlan");
    });
  });

  it("should mark the current paid plan in the pricing table", () => {
    cy.apiSetCloudPlan("pro", { workspaceId: signup.workspaceId, expiryDays: 5 });
    cy.visit(`/${signup.workspaceSlug}`);

    navBarLicenseButton(cloudLicenseText.navBar.daysLeft(5)).should("be.visible").click();
    verifyUpgradePlanModal({ currentPlan: "pro" });
    cy.get(cloudLicenseSelectors.planActionButton("free")).should("not.exist");
    cy.get(cloudLicenseSelectors.planActionButton("basic")).should("not.exist");
    cy.get(cloudLicenseSelectors.planActionButton("team")).should(
      "have.text",
      cloudLicenseText.upgradeModal.upgrade
    );
    cy.get(cloudLicenseSelectors.planActionButton("enterprise")).should(
      "have.text",
      cloudLicenseText.upgradeModal.scheduleCall
    );
    closeUpgradePlanModal();
  });

  it("should show upgrade actions to the admin only and Contact admin wording to builders", () => {
    const builderEmail = `cloud-builder-${Date.now()}@tooljet.test`;
    const endUserEmail = `cloud-enduser-${Date.now()}@tooljet.test`;

    cy.waitForCloudPlan("trial", signup.workspaceId);
    serverRequest("GET", "license/apps/limits").then(({ body }) => {
      const { current, total } = body.appsCount;
      Cypress._.times(total - 1 - current, (index) => createApp(`cloud-role-app-${Date.now()}-${index}`));
    });

    cy.visit(`/${signup.workspaceSlug}`);
    verifyLimitBanner(cloudLicenseText.apps.nearing(9, 10), cloudLicenseText.apps.nearingInfoAdmin, "apps");
    cy.get(cloudLicenseSelectors.limitBanner("apps")).find(cloudLicenseSelectors.upgradeButton).should("be.visible");
    navBarLicenseButton(cloudLicenseText.navBar.daysLeft(14)).should("be.visible");

    cy.apiFullUserOnboarding(fake.firstName, builderEmail, "builder", password);
    cy.apiLogin(adminEmail, password, signup.workspaceId);
    cy.apiFullUserOnboarding(fake.firstName, endUserEmail, "end-user", password);

    cy.apiLogin(builderEmail, password, signup.workspaceId);
    cy.visit(`/${signup.workspaceSlug}`);
    verifyLimitBanner(cloudLicenseText.apps.nearing(9, 10), cloudLicenseText.apps.nearingInfoBuilder, "apps");
    cy.get(cloudLicenseSelectors.limitBanner("apps")).find(cloudLicenseSelectors.upgradeButton).should("not.exist");
    cy.get(cloudLicenseSelectors.navBarActions).should("not.contain.text", "days left");

    cy.apiLogin(endUserEmail, password, signup.workspaceId);
    cy.visit(`/${signup.workspaceSlug}`);
    cy.get(commonSelectors.pageSectionHeader).should("be.visible");
    cy.get(cloudLicenseSelectors.limitBanner("apps")).should("not.exist");
    cy.get(cloudLicenseSelectors.upgradeButton).should("not.exist");
    cy.get(cloudLicenseSelectors.navBarActions).should("not.contain.text", "days left");
  });

  it("should restrict a public app on a plan without public apps", () => {
    // Basic has no multi-environment, so the app can be released without promoting it.
    cy.apiSetCloudPlan("basic", { workspaceId: signup.workspaceId });
    createApp(`cloud-public-app-${Date.now()}`).then((app) => {
      releaseApp(app.id);
      cy.apiMakeAppPublic(app.id);
      serverRequest("GET", `apps/${app.id}`).its("body.slug").then((slug) => {
        cy.clearCookies();
        validatePublicAppLoggedOut(slug).then((response) => {
          expect(response.status).to.equal(403);
          expect(response.body.message).to.equal(cloudLicenseText.publicAppRestricted.code);
        });

        cy.visit(`/applications/${slug}`);
        cy.location("pathname").should("equal", `/error/${cloudLicenseText.publicAppRestricted.code}`);
        cy.get(commonSelectors.modalHeader).should("have.text", cloudLicenseText.publicAppRestricted.title);
        cy.get(commonSelectors.modalDescription).should(
          "have.text",
          cloudLicenseText.publicAppRestricted.message
        );

        // Control: no real cloud plan allows public apps, so the flag is overridden here.
        cy.apiLogin(adminEmail, password, signup.workspaceId);
        cy.task("cloudPlanTerms", "team", { log: false }).then((teamTerms) => {
          cy.apiSetCloudPlan("team", {
            workspaceId: signup.workspaceId,
            terms: {
              app: { ...teamTerms.app, features: { ...teamTerms.app.features, publicApp: true } },
            },
          });
        });
        cy.clearCookies();
        validatePublicAppLoggedOut(slug).its("status").should("equal", 200);
      });
    });
  });

  it("should keep a released app running for the end user after the trial ends [ATC-26a]", () => {
    const appName = `cloud-drop-trial-${Date.now()}`;
    const endUserEmail = `cloud-drop-eu-${Date.now()}@tooljet.test`;
    let trialTerms;

    cy.waitForCloudPlan("trial", signup.workspaceId);
    cy.apiGetCloudLicenseRow(signup.workspaceId).then((row) => {
      trialTerms = row.terms;
    });
    releaseAppWithQuery(appName, signup.workspaceId);
    cy.apiFullUserOnboarding(fake.firstName, endUserEmail, "end-user", password);
    openReleasedAppAsEndUser(endUserEmail, password, signup.workspaceId, appName);

    cy.clearCookies();
    cy.apiLogin(adminEmail, password, signup.workspaceId);
    cy.then(() =>
      cy.apiSetCloudPlan("trial", { workspaceId: signup.workspaceId, terms: trialTerms, expiryDays: -2, wait: false })
    );
    cy.waitForCloudPlan("basic", signup.workspaceId);
    openReleasedAppAsEndUser(endUserEmail, password, signup.workspaceId, appName);
  });

  // lts-3.21 trial also caps apps at 10, so "over the Free limit" is reached from Team (uncapped).
  it("should keep a released app running for the end user when a Team workspace over the Free app limit drops to Free [ATC-26b]", () => {
    const appName = `cloud-drop-team-${Date.now()}`;
    const endUserEmail = `cloud-drop-eu2-${Date.now()}@tooljet.test`;

    cy.apiSetCloudPlan("team", { workspaceId: signup.workspaceId });
    releaseAppWithQuery(appName, signup.workspaceId);
    Cypress._.times(10, (index) => createApp(`cloud-drop-extra-${Date.now()}-${index}`));
    cy.apiFullUserOnboarding(fake.firstName, endUserEmail, "end-user", password);

    cy.clearCookies();
    cy.apiLogin(adminEmail, password, signup.workspaceId);
    cy.apiSetCloudPlan("team", { workspaceId: signup.workspaceId, expiryDays: -10, graceDays: 5, wait: false });
    cy.waitForCloudPlan("basic", signup.workspaceId);
    serverRequest("GET", "license/apps/limits").its("body.appsCount").should((appsCount) => {
      expect(appsCount.total, "Free app limit").to.equal(10);
      expect(appsCount.current, "over the limit").to.equal(11);
    });
    openReleasedAppAsEndUser(endUserEmail, password, signup.workspaceId, appName);
  });

  it("should close the upgrade dialogs on Cancel and Escape without leaving the page [ATC-51]", () => {
    // Free reached through an ended trial: the navbar offers Upgrade only after the trial (cloudTrialBanners).
    cy.apiGetCloudLicenseRow(signup.workspaceId).then((row) =>
      cy.apiSetCloudPlan("trial", { workspaceId: signup.workspaceId, terms: row.terms, expiryDays: -2, wait: false })
    );
    cy.waitForCloudPlan("basic", signup.workspaceId);
    const auditLogsPath = `/${signup.workspaceSlug}/audit-logs`;
    cy.visit(auditLogsPath);

    cy.get('[role="dialog"]').should("contain.text", "Upgrade Your Plan");
    cy.contains('[role="dialog"] button', "Cancel").click();
    cy.get('[role="dialog"]').should("not.exist");
    cy.location("pathname").should("equal", auditLogsPath);

    cy.reload();
    cy.get('[role="dialog"]').should("be.visible").and("contain.text", "Upgrade Your Plan");
    cy.realPress("Escape");
    cy.get('[role="dialog"]').should("not.exist");
    cy.location("pathname").should("equal", auditLogsPath);

    cy.visit(`/${signup.workspaceSlug}`);
    navBarLicenseButton(cloudLicenseText.navBar.upgrade).should("be.visible").click();
    verifyUpgradePlanModal({ currentPlan: "free" });
    cy.realPress("Escape");
    cy.get(cloudLicenseSelectors.upgradePlanModal).should("not.exist");
    cy.location("pathname").should("equal", `/${signup.workspaceSlug}`);

    // Reopening shows the same plan columns; the billing period picked earlier is kept.
    const { plans, planNames, currentPlan } = cloudLicenseText.upgradeModal;
    navBarLicenseButton(cloudLicenseText.navBar.upgrade).click();
    cy.get(cloudLicenseSelectors.planColumns).should("have.length", plans.length);
    plans.forEach((plan) => {
      cy.get(cloudLicenseSelectors.planColumn(plan)).find("h3").should("have.text", planNames[plan]);
    });
    cy.get(cloudLicenseSelectors.planActionButton("free")).should("have.text", currentPlan);
    closeUpgradePlanModal();
  });
});
