import { commonSelectors } from "Selectors/common";
import { instanceSettingsSelector } from "Selectors/platform/eeCommon";
import { openInstanceSettings } from "Support/utils/platform/eeCommon";
import { openSMTPSettings } from "Support/utils/platform/smtp";

const smtp = {
  toggle: '[data-cy="smtp-enable-toggle"] input',
  host: '[data-cy="input-field-host"]',
  port: '[data-cy="input-field-port"]',
  // The user name and sender email fields share one data-cy.
  user: '[data-cy="input-field-user"]',
  password: '[data-cy="input-field-password"]',
  save: '[data-cy="save-button"]',
};

const data = {};

const instanceSettingValue = (key) =>
  cy
    .task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `SELECT value FROM instance_settings WHERE key='${key}';`,
    })
    .then((resp) => resp.rows[0]?.value);

describe("Instance settings - saving", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
  });

  it("should save an instance toggle and keep it after a reload [ATC-01]", () => {
    openInstanceSettings();
    cy.get(instanceSettingsSelector.manageInstanceSettings).click();
    cy.get(instanceSettingsSelector.allowWorkspaceToggle).eq(0).then(($toggle) => {
      data.before = $toggle.is(":checked");
    });
    cy.intercept("PATCH", "**/api/instance-settings").as("saveSettings");

    cy.get(instanceSettingsSelector.allowWorkspaceToggle).eq(0).click();
    cy.get(smtp.save).click();
    cy.wait("@saveSettings").its("response.statusCode").should("eq", 200);

    cy.reload();
    cy.get(instanceSettingsSelector.allowWorkspaceToggle)
      .eq(0)
      .should(($toggle) => expect($toggle.is(":checked")).to.eq(!data.before));
    instanceSettingValue("ALLOW_PERSONAL_WORKSPACE").then((value) =>
      expect(value).to.eq(String(!data.before))
    );

    cy.get(instanceSettingsSelector.allowWorkspaceToggle).eq(0).click();
    cy.get(smtp.save).click();
    cy.wait("@saveSettings").its("response.statusCode").should("eq", 200);
  });

  it("should save SMTP settings and show them after a reload [ATC-02]", () => {
    const stamp = Date.now();
    data.smtpHost = `smtp-${stamp}.example.com`;
    data.smtpUser = `user-${stamp}`;
    data.sender = `sender-${stamp}@example.com`;
    cy.intercept("PATCH", "**/api/smtp").as("saveSmtp");

    openSMTPSettings();
    cy.get(smtp.toggle).then(($toggle) => {
      if (!$toggle.is(":checked")) cy.wrap($toggle).click({ force: true });
    });
    cy.clearAndType(smtp.host, data.smtpHost);
    cy.clearAndType(smtp.port, "2525");
    cy.get(smtp.user).eq(0).clear().type(data.smtpUser);
    cy.clearAndType(smtp.password, "smtp-password");
    cy.get(smtp.user).eq(1).clear().type(data.sender);
    cy.get(smtp.save).click();

    cy.wait("@saveSmtp").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(JSON.stringify(request.body)).to.include(data.smtpHost);
    });
    cy.get(commonSelectors.toastMessage).should("contain.text", "SMTP details updated");

    cy.reload();
    cy.get(smtp.host).should("have.value", data.smtpHost);
    cy.get(smtp.port).should("have.value", "2525");
    cy.get(smtp.user).eq(0).should("have.value", data.smtpUser);
    cy.get(smtp.user).eq(1).should("have.value", data.sender);
    cy.request(`${Cypress.env("server_host")}/api/smtp`).then((res) => {
      expect(res.status).to.eq(200);
      expect(JSON.stringify(res.body)).to.include(data.smtpHost);
    });
  });
});
