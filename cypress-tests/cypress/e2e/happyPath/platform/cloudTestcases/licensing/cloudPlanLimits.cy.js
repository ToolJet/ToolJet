import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { cloudLicenseSelectors } from "Selectors/platform/cloudLicense";
import { cloudLicenseText } from "Texts/platform/cloudLicense";
import {
  archiveUserAndVerify,
  createUserAndExpectStatus,
  generateBulkUsersCSV,
  unarchiveUser,
  verifyLimitBanner,
} from "Support/utils/license";
import { loginToWorkspace } from "Support/utils/platform/ai";
import {
  plainColumn,
  primaryKeyColumn,
  tooljetDatabaseRequest,
  uniqueTableName,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";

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
  serverRequest("POST", "apps", { type: "front-end", name, creation_mode: "DEFAULT" });

const createTable = (name) =>
  tooljetDatabaseRequest("POST", "/table", {
    table_name: name,
    columns: [primaryKeyColumn, plainColumn("name")],
    foreign_keys: [],
  });

const appsLimit = () =>
  serverRequest("GET", "license/apps/limits").then((response) => response.body.appsCount);

const userLimit = (type) =>
  serverRequest("GET", `license/users/limits/${type}`).then((response) => response.body);

// Read the workspace id when the command runs, not when it is queued (signup sets it earlier in the chain).
const tablesLimit = () =>
  cy
    .then(() => serverRequest("GET", `tooljet-db/tables/limits/${Cypress.env("workspaceId")}`))
    .then((response) => response.body.tablesCount);

const countRows = (sql) => cy.runSqlQueryOnDB(sql).then(({ rows }) => Number(rows[0].count));

const fillAppsTo = (total, prefix) =>
  appsLimit().then(({ current }) => {
    Cypress._.times(total - current, (index) => {
      createApp(`${prefix}-${Date.now()}-${index}`).its("status").should("equal", 201);
    });
  });

const switchWorkspace = (email, workspaceId) => {
  loginToWorkspace(email, workspaceId);
  cy.then(() => Cypress.env("workspaceId", workspaceId));
};

describe("Cloud Licensing — Plan Limits", { retries: 0 }, () => {
  let signup;

  const signUp = (plan) => {
    const email = `cloud-limits-${Date.now()}@tooljet.test`;
    cy.apiCloudSignup({ email, name: fake.firstName }).then((result) => {
      signup = result;
      if (plan === "basic") cy.apiSetCloudPlan("basic", { workspaceId: result.workspaceId });
      else cy.waitForCloudPlan("trial", result.workspaceId);
    });
  };

  it("should warn near the Basic app limit and block the 11th app", () => {
    signUp("basic");
    appsLimit().then(({ current, total }) => {
      expect(total).to.equal(10);
      Cypress._.times(total - 1 - current, (index) => {
        createApp(`cloud-limit-app-${Date.now()}-${index}`).its("status").should("equal", 201);
      });
    });

    cy.then(() => cy.visit(`/${signup.workspaceSlug}`));
    verifyLimitBanner(cloudLicenseText.apps.nearing(9, 10), cloudLicenseText.apps.nearingInfoAdmin, "apps");
    cy.get(cloudLicenseSelectors.limitBanner("apps"))
      .find(cloudLicenseSelectors.upgradeButton)
      .should("be.visible");

    createApp(`cloud-limit-app-${Date.now()}-last`).its("status").should("equal", 201);
    cy.reload();
    verifyLimitBanner(cloudLicenseText.apps.reached, cloudLicenseText.apps.reachedInfoAdmin, "apps");
    cy.get(commonSelectors.appCreateButton).should("be.disabled");

    createApp(`cloud-limit-app-${Date.now()}-over`).its("status").should("equal", 451);
  });

  it("should block the third builder on a trial workspace", () => {
    signUp("trial");
    userLimit("editor").should((limit) => {
      expect(limit).to.include({ total: 2, current: 1, canAddUnlimited: false });
    });

    createUserAndExpectStatus(`cloud-builder1-${Date.now()}@tooljet.test`, "builder", 201);
    userLimit("editor").its("current").should("equal", 2);
    createUserAndExpectStatus(`cloud-builder2-${Date.now()}@tooljet.test`, "builder", 451);
  });

  // The invite guard enforces total users (52 = 2 builders + 50 end users), same as self-hosted.
  it("should allow 50 end users on the Basic plan and block users past the total limit", () => {
    signUp("basic");
    userLimit("editor").its("total").should("equal", 2);
    userLimit("viewer").should((limit) => {
      expect(limit).to.include({ total: 50, current: 0, canAddUnlimited: false });
    });

    cy.apiBulkUploadUsers(generateBulkUsersCSV(50, "end-user", "cloudeu")).its("status").should("equal", 201);
    userLimit("viewer").its("current").should("equal", 50);
    createUserAndExpectStatus(`cloud-enduser51-${Date.now()}@tooljet.test`, "end-user", 201);
    createUserAndExpectStatus(`cloud-enduser52-${Date.now()}@tooljet.test`, "end-user", 451);
  });

  it("should warn near the Basic ToolJet database table limit and block the 11th table [ATC-35]", () => {
    signUp("basic");
    tablesLimit().then(({ current, total }) => {
      expect(total).to.equal(10);
      Cypress._.times(9 - current, () => {
        createTable(uniqueTableName("cloud_limit")).its("status").should("equal", 201);
      });
    });

    cy.then(() => cy.visit(`/${signup.workspaceSlug}/database`));
    verifyLimitBanner(cloudLicenseText.database.nearing, cloudLicenseText.database.nearingInfo, "database");
    cy.get(cloudLicenseSelectors.limitBreakdownRow)
      .first()
      .should("have.text", cloudLicenseText.database.tablesRow(9, 10));

    createTable(uniqueTableName("cloud_limit")).its("status").should("equal", 201);
    cy.reload();
    verifyLimitBanner(cloudLicenseText.database.reached, cloudLicenseText.database.reachedInfo, "database");
    cy.get(cloudLicenseSelectors.limitBreakdownRow)
      .first()
      .should("have.text", cloudLicenseText.database.tablesRow(10, 10));

    createTable(uniqueTableName("cloud_limit")).then((response) => {
      expect(response.status).to.equal(451);
      expect(response.body.message).to.equal(cloudLicenseText.database.tableLimitError);
    });
  });

  // Free allows 10 apps per workspace on lts-3.21.
  it("should count the Basic app limit per workspace in both directions [ATC-30]", () => {
    const email = `cloud-limits-ws-${Date.now()}@tooljet.test`;
    let workspaceA;
    let workspaceB;
    let lastAppInA;

    cy.apiCloudSignup({ email, name: fake.firstName }).then(({ workspaceId }) => {
      workspaceA = workspaceId;
      cy.apiSetCloudPlan("basic", { workspaceId });
      const slug = `cloud-limits-b-${Date.now()}`;
      cy.apiCreateWorkspace(slug, slug).then(({ body }) => {
        workspaceB = body.organization_id || body.id;
        cy.apiSetCloudPlan("basic", { workspaceId: workspaceB });
      });
    });

    cy.then(() => switchWorkspace(email, workspaceA));
    createApp(`cloud-ws-a-${Date.now()}-first`).then((response) => {
      expect(response.status).to.equal(201);
      lastAppInA = response.body.id;
    });
    fillAppsTo(10, "cloud-ws-a");
    createApp(`cloud-ws-a-${Date.now()}-last`).then((response) => {
      expect(response.status, "A at 10/10").to.equal(451);
    });
    appsLimit().its("current").should("equal", 10);

    cy.then(() => switchWorkspace(email, workspaceB));
    appsLimit().its("current").should("equal", 0);
    fillAppsTo(10, "cloud-ws-b");
    createApp(`cloud-ws-b-${Date.now()}-over`).its("status").should("equal", 451);

    cy.then(() => switchWorkspace(email, workspaceA));
    cy.then(() => serverRequest("DELETE", `apps/${lastAppInA}`).its("status").should("equal", 200));
    appsLimit().its("current").should("equal", 9);
    createApp(`cloud-ws-a-${Date.now()}-again`).its("status").should("equal", 201);
  });

  // Trial has 2 builder seats (admin + 1) on lts-3.21.
  it("should free a builder seat on archive and refuse unarchive when the workspace is full [ATC-36]", () => {
    const stamp = Date.now();
    const firstBuilder = `cloud-seat-1-${stamp}@tooljet.test`;
    const secondBuilder = `cloud-seat-2-${stamp}@tooljet.test`;
    signUp("trial");

    createUserAndExpectStatus(firstBuilder, "builder", 201);
    createUserAndExpectStatus(secondBuilder, "builder", 451);

    archiveUserAndVerify(firstBuilder);
    userLimit("editor").its("current").should("equal", 1);
    createUserAndExpectStatus(secondBuilder, "builder", 201);
    userLimit("editor").its("current").should("equal", 2);

    unarchiveUser(firstBuilder).then((response) => {
      expect(response.status, "unarchive into a full workspace").to.equal(451);
    });
    userLimit("editor").its("current").should("equal", 2);
  });

  it("should not cap apps, users or tables on the Team plan [ATC-37]", () => {
    signUp("basic");
    cy.then(() => cy.apiSetCloudPlan("team", { workspaceId: signup.workspaceId }));

    // Each count goes one past the lts-3.21 Free limits (10 apps, 52 users, 10 tables).
    Cypress._.times(11, (index) => {
      createApp(`cloud-team-app-${Date.now()}-${index}`).its("status").should("equal", 201);
    });
    cy.apiBulkUploadUsers(generateBulkUsersCSV(52, "end-user", "cloudteam")).its("status").should("equal", 201);
    createUserAndExpectStatus(`cloud-team-extra-${Date.now()}@tooljet.test`, "end-user", 201);
    Cypress._.times(11, () => {
      createTable(uniqueTableName("cloud_team")).its("status").should("equal", 201);
    });

    // An unlimited plan reports no current count, so count the rows.
    appsLimit().its("canAddUnlimited").should("equal", true);
    // An unlimited end-user limit returns an empty body.
    userLimit("viewer").should((body) => expect(body?.total, "no end-user cap").to.equal(undefined));
    tablesLimit().its("canAddUnlimited").should("equal", true);
    cy.then(() => {
      const ws = signup.workspaceId;
      countRows(`SELECT count(*) FROM apps WHERE organization_id = '${ws}' AND type = 'front-end';`).should("equal", 11);
      countRows(`SELECT count(*) FROM organization_users WHERE organization_id = '${ws}';`).should("equal", 54);
      countRows(`SELECT count(*) FROM internal_tables WHERE organization_id = '${ws}';`).should("equal", 11);
    });
  });
});
