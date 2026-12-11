import { fake } from "Fixtures/fake";
import { commonSelectors, commonWidgetSelector, whiteLabelSelectors } from "Selectors/common";
import { commonEeSelectors } from "Selectors/platform/eeCommon";
import { licenseSelectors } from "Selectors/platform/license";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { cloudSettingsSelectors } from "Selectors/platform/cloudSettings";
import { whitelabelTestData } from "Constants/constants/whitelabel";
import { promoteApp } from "Support/utils/platform/multiEnv";
import { signUpOnPlan, wsRequest } from "Support/utils/platform/workspaceLicence";

const data = {};

const loadAppContext = () =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({ url: `${Cypress.env("server_host")}/api/apps/${Cypress.env("appId")}`, headers }).then((app) => {
      Cypress.env("editingVersionId", app.body.editing_version.id);
      Cypress.env("environmentId", app.body.editorEnvironment.id);
      return app.body;
    })
  );

const releaseVersion = (versionId) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method: "PUT",
      url: `${Cypress.env("server_host")}/api/apps/${Cypress.env("appId")}/release`,
      headers,
      body: { versionToBeReleased: versionId },
      failOnStatusCode: false,
    })
  );

const appWithTextQuery = (name) => {
  cy.apiCreateApp(name);
  cy.apiAddQueryToApp({
    queryName: "jsQuery",
    options: { code: "return 'released-ok'", runOnPageLoad: true, hasParamSupport: true },
    dataSourceName: "runjsdefault",
    dsKind: "runjs",
  });
  cy.apiAddComponentToApp(name, "text1", {}, "Text", "{{queries.jsQuery.data}}");
  return loadAppContext();
};

describe("Cloud - shared areas by plan", { retries: 0 }, () => {
  beforeEach(() => {
    data.stamp = Date.now();
  });

  ["basic", "team"].forEach((plan) => {
    it(`should create, release and roll back a version, with promote ${plan === "team" ? "allowed" : "refused"} on ${plan} [ATC-0${plan === "team" ? 2 : 1}]`, () => {
      signUpOnPlan(plan, `cloud-ver-${plan}`);
      appWithTextQuery(`cloud-ver-${plan}-${data.stamp}`);
      cy.apiPublishDraftVersion("v1").then(() => {
        data.v1 = Cypress.env("editingVersionId");
      });
      cy.then(() => releaseVersion(data.v1).its("status").should("be.within", 200, 201));

      cy.then(() => cy.apiPublishDraftVersion("v2"));
      loadAppContext().then(() => {
        data.v2 = Cypress.env("editingVersionId");
      });
      cy.then(() => releaseVersion(data.v2).its("status").should("be.within", 200, 201));
      cy.then(() => releaseVersion(data.v1).its("status").should("be.within", 200, 201));
      cy.then(() =>
        cy.runSqlQueryOnDB(`SELECT current_version_id FROM apps WHERE id='${Cypress.env("appId")}';`).then((res) => {
          expect(res.rows[0].current_version_id, "rolled back to v1").to.eq(data.v1);
        })
      );

      cy.intercept("PUT", "**/api/v2/apps/*/versions/*/promote").as("promote");
      cy.openApp();
      if (plan === "team") {
        promoteApp();
        cy.wait("@promote").its("response.statusCode").should("eq", 200);
      } else {
        cy.get(commonEeSelectors.promoteButton).should(($btn) => {
          expect($btn.length === 0 || $btn.is(":disabled") || $btn.closest("[data-tooltip-content]").length > 0).to.be
            .true;
        });
        cy.getAuthHeaders().then((headers) =>
          cy
            .request({
              method: "PUT",
              url: `${Cypress.env("server_host")}/api/v2/apps/${Cypress.env("appId")}/versions/${Cypress.env("editingVersionId")}/promote`,
              headers,
              body: { currentEnvironmentId: Cypress.env("environmentId") },
              failOnStatusCode: false,
            })
            .its("status")
            .should("be.oneOf", [403, 451])
        );
      }
    });
  });

  ["basic", "team"].forEach((plan, index) => {
    it(`should open a template app in the editor and, for an end user, in the viewer on ${plan} [ATC-0${index + 3}]`, () => {
      data.endUser = `cloud-tpl-eu-${plan}-${data.stamp}@tooljet.test`;
      signUpOnPlan(plan, `cloud-tpl-${plan}`).then(({ email, workspaceId }) => {
        data.adminEmail = email;
        data.workspaceId = workspaceId;
      });
      cy.intercept("POST", "**/api/library_apps").as("fromTemplate");
      cy.visit("/");
      cy.get(commonSelectors.chooseFromTemplateButton, { timeout: 30000 }).click();
      cy.get('[data-cy="create-application-from-template-button"]').click();
      cy.wait("@fromTemplate").then(({ response }) => {
        expect(response.statusCode).to.eq(201);
        data.templateAppId = response.body.app?.[0]?.id || response.body.id;
      });
      cy.url({ timeout: 60000 }).should("include", "/apps/");
      cy.get(commonSelectors.canvas, { timeout: 60000 }).should("exist");

      cy.then(() => {
        Cypress.env("appId", data.templateAppId);
        loadAppContext();
      });
      cy.apiPublishDraftVersion("v1");
      cy.then(() => releaseVersion(Cypress.env("editingVersionId")));
      cy.apiFullUserOnboarding(fake.firstName, data.endUser, "end-user", "password");
      cy.clearCookies();
      cy.then(() => cy.apiLogin(data.endUser, "password", data.workspaceId));
      cy.then(() => cy.visit(`/applications/${data.templateAppId}`));
      cy.get(commonSelectors.canvas, { timeout: 60000 }).should("exist");
      cy.contains(/not have access|restricted|upgrade/i).should("not.exist");
    });
  });

  it("should keep a released app running for an end user after the trial ends, over the Free app limit [ATC-05]", () => {
    data.endUser = `cloud-trial-eu-${data.stamp}@tooljet.test`;
    signUpOnPlan("trial", "cloud-trial-end").then(({ email, workspaceId }) => {
      data.adminEmail = email;
      data.workspaceId = workspaceId;
    });
    appWithTextQuery(`cloud-trial-released-${data.stamp}`).then(() => {
      data.releasedAppId = Cypress.env("appId");
    });
    cy.apiPublishDraftVersion("v1");
    cy.then(() => releaseVersion(Cypress.env("editingVersionId")).its("status").should("be.within", 200, 201));
    Cypress._.times(10, (index) => cy.apiCreateApp(`cloud-trial-filler-${data.stamp}-${index}`));
    cy.apiFullUserOnboarding(fake.firstName, data.endUser, "end-user", "password");

    cy.then(() => cy.apiSetCloudPlan("trial", { workspaceId: data.workspaceId, expiryDays: -2, wait: false }));
    cy.then(() => cy.waitForCloudPlan("basic", data.workspaceId));

    cy.clearCookies();
    cy.then(() => cy.apiLogin(data.endUser, "password", data.workspaceId));
    cy.intercept("POST", "**/api/data-queries/*/run**").as("runQuery");
    cy.then(() => cy.visit(`/applications/${data.releasedAppId}`));
    cy.wait("@runQuery").its("response.body.status").should("eq", "ok");
    cy.get(commonWidgetSelector.draggableWidget("text1")).should("contain.text", "released-ok");
  });

  it("should stop applying white labelling when Team expires and restore it with Team [ATC-06]", () => {
    const pageTitle = `QA title ${data.stamp}`;
    signUpOnPlan("team", "cloud-wl-expire").then(({ workspaceId }) => {
      data.workspaceId = workspaceId;
      cy.apiUpdateWhiteLabeling({ white_label_logo: whitelabelTestData.logo, white_label_text: pageTitle }, workspaceId);
    });
    cy.then(() => cy.apiSetCloudPlan("team", { workspaceId: data.workspaceId, expiryDays: -2, wait: false }));
    cy.then(() => cy.waitForCloudPlan("basic", data.workspaceId));

    cy.then(() => cy.visit(`/${data.workspaceId}/settings/white-labelling`));
    cy.get(cloudSettingsSelectors.paidFeatureButton, { timeout: 30000 }).should("be.visible");
    cy.get(whiteLabelSelectors.pageTitleInput).should("be.disabled");
    cy.title().should("not.eq", pageTitle);

    cy.then(() => cy.apiSetCloudPlan("team", { workspaceId: data.workspaceId }));
    cy.then(() => cy.visit(`/${data.workspaceId}/settings/white-labelling`));
    cy.get(whiteLabelSelectors.pageTitleInput, { timeout: 30000 }).should("be.enabled").and("have.value", pageTitle);
  });

  it("should create a custom group on a paid plan and refuse it on Free [ATC-07]", () => {
    signUpOnPlan("team", "cloud-group-paid").then(({ email, workspaceId }) => {
      data.adminEmail = email;
      data.teamWorkspaceId = workspaceId;
    });
    cy.intercept("POST", "**/api/v2/group-permissions").as("createGroup");
    cy.then(() => cy.visit(`/${data.teamWorkspaceId}/workspace-settings/groups`));
    cy.get('[data-cy="create-new-group-button"]', { timeout: 30000 }).click();
    cy.clearAndType('[data-cy="group-name-input"]', `qa-group-${data.stamp}`);
    cy.get('[data-cy="create-group-button"]').click();
    cy.wait("@createGroup").its("response.statusCode").should("eq", 201);

    signUpOnPlan("basic", "cloud-group-free").then(({ workspaceId }) => {
      cy.getAuthHeaders().then((headers) =>
        cy
          .request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/v2/group-permissions`,
            headers,
            body: { name: `qa-free-group-${data.stamp}` },
            failOnStatusCode: false,
          })
          .its("status")
          .should("eq", 451)
      );
      cy.visit(`/${workspaceId}/workspace-settings/groups`);
      cy.get(licenseSelectors.paidFeatureButton, { timeout: 30000 }).should("be.visible");
    });
  });

  it("should open the git sync page on a paid plan and lock it on Free [ATC-08]", () => {
    signUpOnPlan("team", "cloud-git-paid").then(({ workspaceId }) => {
      cy.intercept("GET", "**/api/git-sync/**").as("gitSync");
      cy.visit(`/${workspaceId}/workspace-settings/configure-git`);
      cy.wait("@gitSync").its("response.statusCode").should("be.lessThan", 400);
      cy.get('[data-cy="github-git-card"]', { timeout: 30000 }).should("be.visible");
    });
    signUpOnPlan("basic", "cloud-git-free").then(({ workspaceId }) => {
      cy.visit(`/${workspaceId}/workspace-settings/configure-git`);
      cy.get(licenseSelectors.paidFeatureButton, { timeout: 30000 }).should("be.visible");
      wsRequest(workspaceId, "POST", "/git-sync/configs", {
        body: { gitUrl: "https://github.com/example/repo.git", branchName: "main", gitType: "github_https" },
      })
        .its("status")
        .should("eq", 451);
    });
  });

  it("should create a data source and run a query against it [ATC-09]", () => {
    data.dataSourceName = `cloud-rest-${data.stamp}`;
    signUpOnPlan("team", "cloud-ds");
    cy.apiCreateDataSource(`${Cypress.env("server_host")}/api/data-sources`, data.dataSourceName, "restapi", [
      { key: "url", value: "https://jsonplaceholder.typicode.com" },
      { key: "auth_type", value: "none" },
    ]);
    cy.apiCreateApp(`cloud-ds-app-${data.stamp}`);
    cy.apiAddQueryToApp({
      queryName: "restQuery",
      options: { method: "get", url: "/todos/1", headers: [["", ""]], url_params: [["", ""]], body: [["", ""]] },
      dataSourceName: data.dataSourceName,
      dsKind: "restapi",
    });
    cy.intercept("POST", "**/api/data-queries/*/versions/*/run/*").as("runQuery");
    cy.openApp();
    cy.get('[data-cy="list-query-restquery"]').click();
    cy.get(dataSourceSelector.queryCreateAndRunButton).click();
    cy.wait("@runQuery").then(({ response }) => {
      expect(response.body.status).to.eq("ok");
      expect(response.body.data.id).to.eq(1);
    });
  });

  it("should list an event on the audit logs page on a paid plan [ATC-10]", () => {
    signUpOnPlan("team", "cloud-audit").then(({ workspaceId }) => {
      data.workspaceId = workspaceId;
    });
    cy.apiCreateApp(`cloud-audit-app-${data.stamp}`);
    cy.intercept("GET", "**/api/audit-logs*").as("auditLogs");
    cy.then(() => cy.visit(`/${data.workspaceId}/audit-logs`));
    cy.wait("@auditLogs").then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(JSON.stringify(response.body)).to.include("APP_CREATE");
    });
    cy.contains(`cloud-audit-app-${data.stamp}`, { timeout: 30000 }).should("be.visible");
  });

  it("should sign up through single sign-on on Cloud [ATC-11]", function () {
    if (!Cypress.env("GITHUB_SSO_USERNAME") || !Cypress.env("GITHUB_SSO_PASSWORD")) this.skip();
    cy.clearCookies();
    cy.visit("/signup");
    cy.contains("button", /GitHub/i, { timeout: 30000 }).click();
    cy.origin("https://github.com", { args: { user: Cypress.env("GITHUB_SSO_USERNAME"), pass: Cypress.env("GITHUB_SSO_PASSWORD") } }, ({ user, pass }) => {
      cy.get("#login_field").type(user);
      cy.get("#password").type(pass, { log: false });
      cy.get('input[type="submit"]').click();
    });
    cy.location("pathname", { timeout: 60000 }).should("not.contain", "/signup");
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({ url: `${Cypress.env("server_host")}/api/profile`, headers, failOnStatusCode: false })
        .its("status")
        .should("eq", 200)
    );
  });
});
