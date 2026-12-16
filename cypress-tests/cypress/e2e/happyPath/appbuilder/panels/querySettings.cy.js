import { panelLogin } from "Support/utils/appBuilder/panelAudit";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";

describe("Periodic query settings layout", { testIsolation: false }, () => {
  before(() => {
    panelLogin();
    cy.apiCreateApp(`query-settings-layout-${Date.now()}`);
    cy.apiAddQueryToApp({
      queryName: "periodic",
      options: { runPeriodically: true },
      dataSourceName: "runjsdefault",
      dsKind: "runjs",
    });
    cy.then(() => cy.visit(`/${Cypress.env("workspaceId")}/apps/${Cypress.env("appId")}`, {
      onBeforeLoad: (win) => win.localStorage.setItem("walkthroughCompleted", "true"),
    }));
    openQueriesPanel();
    cy.get('[data-cy="list-query-periodic"]').click();
    cy.get('[data-cy="query-tab-settings"]').click();
  });

  after(() => cy.apiDeleteApp());

  it("gives the interval editor the available width below its label", () => {
    cy.get('[data-cy="label-time-interval-input"]').should("have.text", "Time interval (ms)").then(($label) => {
      cy.get('[data-cy="time-interval-input-field"]').should(($field) => {
        const label = $label[0].getBoundingClientRect();
        const field = $field[0].getBoundingClientRect();
        expect(field.top).to.be.at.least(label.bottom);
        expect(field.width).to.be.closeTo(label.width, 1);
      });
    });
  });

  it("uses the periodic toggle typography for its inactive-tab option", () => {
    cy.get('[data-cy="run-query-periodically-toggle-label"]').then(($label) => {
      const style = getComputedStyle($label[0]);
      cy.get('[data-cy="run-periodically-in-background-toggle-label"]').should(($nested) => {
        const nested = getComputedStyle($nested[0]);
        expect(nested.fontSize).to.equal(style.fontSize);
        expect(nested.fontWeight).to.equal(style.fontWeight);
        expect(nested.color).to.equal(style.color);
      });
    });
  });
});
