import { fake } from "Fixtures/fake";
import { sanitize } from "Support/utils/common";

const auditSelectors = {
  filterColumn: '[data-cy="select-users-dropdown"]',
  row: (index) => `[data-cy="audit-table-row-${index}"]`,
  anyRow: '[data-cy^="audit-table-row-"]',
  userEmail: '[data-cy="audit-log-user-email"]',
  actionType: '[data-cy="audit-log-action-type"]',
};

const data = {};
const day = 24 * 60 * 60 * 1000;

const auditLogs = (params) =>
  cy.request({
    url: `${Cypress.env("server_host")}/api/audit-logs?${new URLSearchParams(params).toString()}`,
    headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
    failOnStatusCode: false,
  });

const lastHour = () => ({
  timeFrom: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  timeTo: new Date(Date.now() + 60 * 1000).toISOString(),
});

const auditPage = (params = {}) => {
  cy.intercept("GET", "**/api/audit-logs?*").as("auditLogs");
  cy.visit(`/${Cypress.env("workspaceSlug") || "my-workspace"}/audit-logs?${new URLSearchParams(params).toString()}`);
  return cy.wait("@auditLogs");
};

describe("Audit logs", () => {
  beforeEach(() => {
    data.email = `audit-${Date.now()}@example.com`;
    data.appName = `audit-app-${Date.now()}`;
    cy.apiLogin();
    cy.apiFullUserOnboarding(sanitize(fake.firstName), data.email, "builder");
    cy.apiGetUserDetails(data.email).then((res) => {
      data.userId = res.body.users.find((u) => u.email === data.email).user_id;
    });
    cy.apiLogout();
    cy.apiLogin(data.email, "password");
    cy.apiCreateApp(data.appName).then(() => {
      data.appId = Cypress.env("appId");
    });
    cy.apiLogout();
    cy.apiLogin();
  });

  it("should filter the list by user and action [ATC-01]", () => {
    auditPage();

    cy.get(auditSelectors.filterColumn).eq(0).click().type(data.email);
    cy.contains(`${auditSelectors.filterColumn} *`, data.email).last().click({ force: true });
    cy.get(auditSelectors.filterColumn).last().find("button").click();

    cy.wait("@auditLogs").then(({ request, response }) => {
      expect(request.url).to.include(`users=${data.userId}`);
      expect(response.statusCode).to.eq(200);
      response.body.audit_logs.forEach((log) => expect(log.user_id).to.eq(data.userId));
    });
    cy.get(auditSelectors.anyRow).each(($row) =>
      expect($row.find(auditSelectors.userEmail).text()).to.eq(data.email)
    );

    cy.then(() =>
      auditLogs({ ...lastHour(), users: data.userId, actions: "APP_CREATE" }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.audit_logs).to.have.length(1);
        expect(res.body.audit_logs[0].action_type).to.eq("APP_CREATE");
      })
    );
  });

  it("should filter the list by date range [ATC-02]", () => {
    const older = {
      timeFrom: new Date(Date.now() - 3 * day).toISOString(),
      timeTo: new Date(Date.now() - 2 * day).toISOString(),
    };

    auditPage({ ...older, usersList: "" }).then(({ request, response }) => {
      expect(request.url).to.include("timeFrom=");
      expect(response.statusCode).to.eq(200);
      const emails = response.body.audit_logs.map((log) => log.user?.email);
      expect(emails).to.not.include(data.email);
    });
    cy.contains(auditSelectors.userEmail, data.email).should("not.exist");

    cy.then(() =>
      auditLogs({ ...lastHour(), users: data.userId }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.audit_logs.length).to.be.greaterThan(0);
      })
    );
    cy.then(() =>
      auditLogs({ ...older, users: data.userId }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.audit_logs).to.have.length(0);
      })
    );
  });

  it("should record a real action as one event with the right fields [ATC-03]", () => {
    auditPage();
    cy.contains(auditSelectors.anyRow, data.email)
      .should("be.visible")
      .within(() => {
        cy.get(auditSelectors.userEmail).should("have.text", data.email);
        cy.get(auditSelectors.actionType).should("contain.text", "APP_CREATE");
      });

    auditLogs({ ...lastHour(), users: data.userId, actions: "APP_CREATE" }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.audit_logs).to.have.length(1);
      const log = res.body.audit_logs[0];
      expect(log.resource_id).to.eq(data.appId);
      expect(log.resource_type).to.eq("APP");
      expect(log.resource_name).to.eq(data.appName);
      expect(log.organization_id).to.eq(Cypress.env("workspaceId"));
    });
  });

  it("should refuse a range longer than the licence allows and a request without dates [ATC-04]", () => {
    cy.request({
      url: `${Cypress.env("server_host")}/api/license/audit-logs/max-duration`,
      headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
    }).then((res) => {
      const maxDays = Number(res.body.maxDuration ?? res.body.max_duration ?? res.body);
      expect(maxDays, "max duration").to.be.greaterThan(0);

      auditLogs({
        timeFrom: new Date(Date.now() - (maxDays + 2) * day).toISOString(),
        timeTo: new Date().toISOString(),
      }).then((tooLong) => {
        expect(tooLong.status).to.eq(451);
        expect(tooLong.body.message).to.match(/You can only access logs (for a maximum duration|from the last)/);
      });
    });

    auditLogs({ timeTo: new Date().toISOString() }).its("status").should("eq", 400);
  });
});
