import { fake } from "Fixtures/fake";

const DAY_MS = 24 * 60 * 60 * 1000;

const limitsOf = (workspaceId) =>
  cy.getAuthHeaders().then((headers) => {
    const get = (path) =>
      cy
        .request({
          url: `${Cypress.env("server_host")}/api/${path}`,
          headers: { ...headers, "Tj-Workspace-Id": workspaceId },
          log: false,
        })
        .its("body");
    return get("license/apps/limits").then(({ appsCount }) =>
      get(`tooljet-db/tables/limits/${workspaceId}`).then(({ tablesCount }) => ({ appsCount, tablesCount }))
    );
  });

describe("Cloud Licensing — Workspace Plan Resolution", { retries: 0 }, () => {
  const teamOnlyFeatures = ["auditLogs", "multiEnvironment", "gitSync", "customGroups"];
  let workspaceId;
  let trialTerms;

  beforeEach(() => {
    const email = `cloud-plan-${Date.now()}@tooljet.test`;
    cy.apiCloudSignup({ email, name: fake.firstName }).then((signup) => {
      workspaceId = signup.workspaceId;
      cy.apiGetCloudLicenseRow(workspaceId).then((row) => {
        trialTerms = row.terms;
      });
    });
  });

  it("should give a new cloud signup a 14-day trial for its workspace [ATC-16]", () => {
    cy.apiGetCloudLicenseRow(workspaceId).then((row) => {
      expect(row.license_type).to.equal("trial");
      // source: baseline:main/cloud.md › trial expiry 14 days out (±1 day)
      const daysToExpiry = (new Date(row.expiry_date).getTime() - Date.now()) / DAY_MS;
      expect(daysToExpiry, "days until trial expiry").to.be.within(13, 15);
      expect(row.terms.apps).to.equal(10);
      expect(row.terms.users).to.include({ editor: 2, viewer: 50 });
    });
    cy.waitForCloudPlan("trial", workspaceId).then((access) => {
      expect(access.licenseStatus).to.include({ isLicenseValid: true, isExpired: false });
      expect(access.auditLogs).to.equal(true);
    });
  });

  it("should fall back to the Basic plan when the workspace has no licence", () => {
    cy.apiSetCloudPlan("basic", { workspaceId }).then((access) => {
      expect(access.licenseStatus.isLicenseValid).to.equal(false);
      teamOnlyFeatures.forEach((feature) => expect(access[feature], feature).to.equal(false));
    });
  });

  it("should resolve Pro and Team terms from PlanTerms for the workspace [ATC-18]", () => {
    cy.apiSetCloudPlan("pro", { workspaceId }).then((access) => {
      expect(access.plan).to.equal("pro");
      expect(access.licenseStatus.isLicenseValid).to.equal(true);
      expect(access.customStyling).to.equal(true);
      expect(access.whiteLabelling).to.equal(true);
      teamOnlyFeatures.forEach((feature) => expect(access[feature], feature).to.equal(false));
    });

    cy.apiSetCloudPlan("team", { workspaceId }).then((access) => {
      expect(access.plan).to.equal("team");
      teamOnlyFeatures.forEach((feature) => expect(access[feature], feature).to.equal(true));
    });
  });

  it("should treat an expired trial as Basic", () => {
    cy.apiSetCloudPlan("trial", { workspaceId, terms: trialTerms, expiryDays: -2, wait: false });
    cy.waitForCloudPlan("basic", workspaceId).then((access) => {
      teamOnlyFeatures.forEach((feature) => expect(access[feature], feature).to.equal(false));
    });
  });

  ["starter", "basicplus"].forEach((plan) => {
    it(`should resolve the ${plan} plan with the limits from its PlanTerms [ATC-19]`, () => {
      // source: server/ee/licensing/constants/PlanTerms.ts (Starter 2 apps / 5 tables, Basic Plus 10 / 10)
      const expected = { starter: { apps: 2, tables: 5 }, basicplus: { apps: 10, tables: 10 } }[plan];
      cy.task("cloudPlanTerms", plan).then((terms) => {
        expect(terms.apps, "PlanTerms apps").to.equal(expected.apps);
        expect(terms.database.table, "PlanTerms tables").to.equal(expected.tables);
        cy.apiSetCloudPlan(plan, { workspaceId }).then((access) => {
          expect(access.licenseStatus.isLicenseValid).to.equal(true);
          expect(access.plan).to.equal(plan);
          [...teamOnlyFeatures, "customStyling"].forEach((feature) => {
            expect(access[feature], feature).to.equal(Boolean(terms.features?.[feature]));
          });
        });
        limitsOf(workspaceId).then(({ appsCount, tablesCount }) => {
          expect(appsCount.total, "apps limit").to.equal(expected.apps);
          expect(tablesCount.total, "tables limit").to.equal(expected.tables);
        });
      });
    });
  });

  it("should fall back to the Starter defaults when a Starter licence has expired [ATC-23]", () => {
    // source: server/ee/licensing/configs/organization-license.ts (expired starter keeps STARTER_PLAN_TERMS_CLOUD)
    cy.apiSetCloudPlan("starter", { workspaceId, expiryDays: -10, wait: false });
    cy.waitForCloudPlan("basic", workspaceId).then((access) => {
      expect(access.licenseStatus.isExpired, "licence expired").to.equal(true);
    });
    limitsOf(workspaceId).then(({ appsCount, tablesCount }) => {
      expect(appsCount.total, "apps limit stays Starter, not Free (10)").to.equal(2);
      expect(tablesCount.total, "tables limit stays Starter").to.equal(5);
    });
  });

  it("should keep a paid plan valid during its grace period", () => {
    cy.apiSetCloudPlan("team", { workspaceId, expiryDays: -1, graceDays: 5 }).then((access) => {
      expect(access.licenseStatus.isLicenseValid).to.equal(true);
      teamOnlyFeatures.forEach((feature) => expect(access[feature], feature).to.equal(true));
    });
  });

  it("should drop a paid plan to Basic once its grace period has ended", () => {
    cy.apiSetCloudPlan("team", { workspaceId, expiryDays: -10, graceDays: 5, wait: false });
    cy.waitForCloudPlan("basic", workspaceId).then((access) => {
      teamOnlyFeatures.forEach((feature) => expect(access[feature], feature).to.equal(false));
    });
  });

  it("should keep plans separate for two workspaces of the same user", () => {
    const secondWorkspace = `cloud-ws-${Date.now()}`;
    cy.apiCreateWorkspace(secondWorkspace, secondWorkspace).then(({ body }) => {
      const secondId = body.organization_id || body.id;
      cy.apiSetCloudPlan("team", { workspaceId });
      cy.waitForCloudPlan("basic", secondId);
      cy.waitForCloudPlan("team", workspaceId);
    });
  });
});
