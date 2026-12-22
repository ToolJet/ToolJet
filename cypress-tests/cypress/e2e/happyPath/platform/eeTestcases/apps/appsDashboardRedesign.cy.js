import {
  itemsDashboardSelector,
  visitItemsDashboard,
  chooseDashboardView,
  chooseDashboardSort,
  visibleRowNames,
  listDashboardItems,
  deleteDashboardItems,
} from "Support/utils/platform/itemsDashboard";
import { dashboardRunId } from "Support/utils/workflows/workflowDashboard";

const RUN = dashboardRunId();

const searchList = (text) => cy.get('[data-cy="search-input"]').first().clear().type(text);

const resetView = (appType) =>
  cy.window().then((win) => win.localStorage.removeItem(`tj-dashboard-view-${appType}`));

const cleanupRunItems = (appType) =>
  listDashboardItems(appType, RUN).then((items) =>
    deleteDashboardItems(items.filter((item) => item.name.startsWith(RUN)).map((item) => item.id))
  );

describe("Apps dashboard - view, sort and loading (Redesign 2.0)", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    resetView("front-end");
    resetView("module");
  });

  afterEach(() => {
    resetView("front-end");
    resetView("module");
    cleanupRunItems("front-end");
    cleanupRunItems("module");
  });

  it("should show the app as a card in Grid view and keep Grid view after a reload", () => {
    const app = `${RUN}-grid`;
    cy.apiCreateApp(app);
    visitItemsDashboard("front-end");
    chooseDashboardView("Grid view");
    cy.get('[role="tabpanel"][data-state="active"]').should("contain.text", app);
    cy.get('[role="tabpanel"][data-state="active"]').find('[role="row"]').should("not.exist");
    cy.reload();
    cy.get(itemsDashboardSelector.viewTabs)
      .contains('[role="tab"]', "Grid view")
      .should("have.attr", "data-state", "active");
    cy.get('[role="tabpanel"][data-state="active"]').should("contain.text", app);
  });

  it("should keep the Modules dashboard in List view after Apps switches to Grid view", () => {
    // The view tabs only render when the list has items, so each dashboard gets one run item.
    cy.apiCreateApp(`${RUN}-view`);
    cy.apiCreateModule(`${RUN}-view-mod`);
    visitItemsDashboard("front-end");
    chooseDashboardView("Grid view");
    visitItemsDashboard("module");
    cy.get(itemsDashboardSelector.viewTabs)
      .contains('[role="tab"]', "List view")
      .should("have.attr", "data-state", "active");
    visitItemsDashboard("front-end");
    cy.get(itemsDashboardSelector.viewTabs)
      .contains('[role="tab"]', "Grid view")
      .should("have.attr", "data-state", "active");
  });

  // Sort is built but its toolbar is switched off in the dashboard for now; re-enable these two when the Sort menu ships.
  it.skip("should order apps A to Z and Z to A, and Reset back to Recent activity", () => {
    ["c", "a", "b"].forEach((suffix) => cy.apiCreateApp(`${RUN}-sort-${suffix}`));
    visitItemsDashboard("front-end");
    searchList(`${RUN}-sort`);
    cy.contains('[role="row"]', `${RUN}-sort-c`).should("be.visible");

    chooseDashboardSort("A → Z");
    visibleRowNames(`${RUN}-sort`).should("deep.equal", ["a", "b", "c"].map((s) => `${RUN}-sort-${s}`));
    chooseDashboardSort("Z → A");
    visibleRowNames(`${RUN}-sort`).should("deep.equal", ["c", "b", "a"].map((s) => `${RUN}-sort-${s}`));

    chooseDashboardSort("Reset");
    cy.get(itemsDashboardSelector.sortTrigger).click();
    cy.contains('[role="menuitemradio"]', "Latest first").should("have.attr", "aria-checked", "true");
    cy.get("body").type("{esc}");
  });

  it.skip("should put the app modified last at the top for Newest first and at the bottom for Oldest first", () => {
    ["a", "b", "c"].forEach((suffix) => cy.apiCreateApp(`${RUN}-mod-${suffix}`));
    listDashboardItems("front-end", `${RUN}-mod-a`).then((items) => {
      const appId = items.find((item) => item.name === `${RUN}-mod-a`).id;
      cy.getAuthHeaders().then((headers) =>
        cy
          .request({
            method: "PUT",
            url: `${Cypress.env("server_host")}/api/apps/${appId}`,
            headers,
            body: { app: { name: `${RUN}-mod-a2` } },
          })
          .its("status")
          .should("equal", 200)
      );
    });
    visitItemsDashboard("front-end");
    searchList(`${RUN}-mod`);
    chooseDashboardSort("Oldest first");
    visibleRowNames(`${RUN}-mod`).then((rows) => expect(rows[rows.length - 1]).to.equal(`${RUN}-mod-a2`));
    chooseDashboardSort("Newest first");
    visibleRowNames(`${RUN}-mod`).then((rows) => expect(rows[0]).to.equal(`${RUN}-mod-a2`));
  });

  it("should show the loading state while the apps list request is slow, then the rows", () => {
    const app = `${RUN}-load`;
    cy.apiCreateApp(app);
    cy.intercept({ method: "GET", pathname: "/api/v2/apps", query: { type: "front-end" } }, (req) => {
      req.on("response", (res) => {
        res.setDelay(3000);
      });
    }).as("slowApps");
    cy.visit(`/${Cypress.env("workspaceId")}`);
    cy.get(itemsDashboardSelector.grid).first().should("have.attr", "aria-busy", "true");
    cy.get('[data-cy="dashboard-no-apps"]').should("not.exist");
    cy.wait("@slowApps");
    cy.get(itemsDashboardSelector.grid).first().should("not.have.attr", "aria-busy", "true");
    cy.contains('[role="row"]', app).should("be.visible");
  });
});
