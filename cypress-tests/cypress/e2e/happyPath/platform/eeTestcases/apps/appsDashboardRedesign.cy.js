import { commonSelectors } from "Selectors/common";
import {
  itemsDashboardSelector,
  visitItemsDashboard,
  chooseDashboardView,
  selectDashboardRow,
  listDashboardItems,
  deleteDashboardItems,
  hideQueryDevtools,
} from "Support/utils/platform/itemsDashboard";
import { dashboardRunId } from "Support/utils/workflows/workflowDashboard";

const RUN = dashboardRunId();

const resetView = (appType) =>
  cy.window().then((win) => win.localStorage.removeItem(`tj-dashboard-view-${appType}`));

const cleanupRunItems = (appType) =>
  listDashboardItems(appType, RUN).then((items) =>
    deleteDashboardItems(items.filter((item) => item.name.startsWith(RUN)).map((item) => item.id))
  );

const isPinned = (name) =>
  listDashboardItems("front-end", name).then((items) => items.find((item) => item.name === name)?.pinned === true);

describe("Apps dashboard - view, pins, bulk delete and loading (Redesign 2.0)", () => {
  beforeEach(() => {
    hideQueryDevtools();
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
    cy.get(itemsDashboardSelector.viewPanel.grid).should("have.attr", "data-state", "active");
    cy.get(itemsDashboardSelector.card(app)).should("be.visible");
    cy.get(itemsDashboardSelector.viewPanel.grid).find(itemsDashboardSelector.anyRow).should("not.exist");
    cy.reload();
    cy.get(itemsDashboardSelector.viewTab["Grid view"]).should("have.attr", "data-state", "active");
    cy.get(itemsDashboardSelector.card(app)).should("be.visible");
  });

  it("should keep the Modules dashboard in List view after Apps switches to Grid view", () => {
    // The view tabs only render when the list has items, so each dashboard gets one run item.
    cy.apiCreateApp(`${RUN}-view`);
    cy.apiCreateModule(`${RUN}-view-mod`);
    visitItemsDashboard("front-end");
    chooseDashboardView("Grid view");
    visitItemsDashboard("module");
    cy.get(itemsDashboardSelector.viewTab["List view"]).should("have.attr", "data-state", "active");
    visitItemsDashboard("front-end");
    cy.get(itemsDashboardSelector.viewTab["Grid view"]).should("have.attr", "data-state", "active");
  });

  it("should pin an app from its row, keep it pinned after a reload, and unpin it", () => {
    const first = `${RUN}-pin1`;
    const second = `${RUN}-pin2`;
    cy.apiCreateApp(first);
    cy.apiCreateApp(second);
    visitItemsDashboard("front-end");
    cy.get(itemsDashboardSelector.row(second)).trigger("mouseover");
    cy.get(itemsDashboardSelector.pinButton(second)).click({ force: true });
    cy.get(itemsDashboardSelector.unpinButton(second)).should("exist");
    isPinned(second).should("equal", true);

    cy.reload();
    cy.get(itemsDashboardSelector.unpinButton(second)).should("exist");
    cy.get(itemsDashboardSelector.anyRow).then(($rows) => {
      const names = [...$rows].map((row) => row.innerText || "");
      const secondIndex = names.findIndex((text) => text.includes(second));
      const firstIndex = names.findIndex((text) => text.includes(first));
      expect(secondIndex, "pinned app is listed above the unpinned one").to.be.lessThan(firstIndex);
    });

    cy.get(itemsDashboardSelector.unpinButton(second)).click({ force: true });
    cy.get(itemsDashboardSelector.pinButton(second)).should("exist");
    isPinned(second).should("equal", false);
  });

  it("should delete two selected apps from the selection bar and keep the unselected one", () => {
    const [a, b, keep] = ["del-a", "del-b", "del-keep"].map((suffix) => `${RUN}-${suffix}`);
    [a, b, keep].forEach((name) => cy.apiCreateApp(name));
    visitItemsDashboard("front-end");
    selectDashboardRow(a);
    selectDashboardRow(b);
    cy.get(itemsDashboardSelector.selectionBarDelete).click();
    cy.get(commonSelectors.modalHeader).should("have.text", "Delete selected apps?");
    cy.get(itemsDashboardSelector.dialogMessage).should("contain.text", "delete 2 apps");
    cy.get(itemsDashboardSelector.bulkDeleteButton).click();
    cy.get('[role="dialog"]').should("not.exist");
    cy.get(itemsDashboardSelector.row(a)).should("not.exist");
    cy.get(itemsDashboardSelector.row(b)).should("not.exist");
    cy.get(itemsDashboardSelector.row(keep)).should("be.visible");
    cy.reload();
    cy.get(itemsDashboardSelector.row(keep)).should("be.visible");
    cy.get(itemsDashboardSelector.row(a)).should("not.exist");

    selectDashboardRow(keep);
    cy.get(itemsDashboardSelector.selectionBar).invoke("text").should("match", /\b1 app\b/);
  });

  // Sort is built but its toolbar is switched off in the dashboard for now. When the Sort menu ships, enable this
  // test and import chooseDashboardSort and visibleRowNames from itemsDashboard.
  // const searchList = (text) => cy.get('[data-cy="search-input"]').first().clear().type(text);
  //
  // it("should sort apps A to Z, Z to A, Oldest and Newest first, and Reset back to Recent activity", () => {
  //   ["c", "a", "b"].forEach((suffix) => cy.apiCreateApp(`${RUN}-sort-${suffix}`));
  //   visitItemsDashboard("front-end");
  //   searchList(`${RUN}-sort`);
  //   cy.contains('[role="row"]', `${RUN}-sort-c`).should("be.visible");
  //
  //   chooseDashboardSort("A → Z");
  //   visibleRowNames(`${RUN}-sort`).should("deep.equal", ["a", "b", "c"].map((s) => `${RUN}-sort-${s}`));
  //   chooseDashboardSort("Z → A");
  //   visibleRowNames(`${RUN}-sort`).should("deep.equal", ["c", "b", "a"].map((s) => `${RUN}-sort-${s}`));
  //
  //   chooseDashboardSort("Reset");
  //   cy.get(itemsDashboardSelector.sortTrigger).click();
  //   cy.contains('[role="menuitemradio"]', "Latest first").should("have.attr", "aria-checked", "true");
  //   cy.get("body").type("{esc}");
  //
  //   // Modifying one app moves it to the top for Newest first and the bottom for Oldest first.
  //   listDashboardItems("front-end", `${RUN}-sort-a`).then((items) => {
  //     const appId = items.find((item) => item.name === `${RUN}-sort-a`).id;
  //     cy.getAuthHeaders().then((headers) =>
  //       cy
  //         .request({
  //           method: "PUT",
  //           url: `${Cypress.env("server_host")}/api/apps/${appId}`,
  //           headers,
  //           body: { app: { name: `${RUN}-sort-a2` } },
  //         })
  //         .its("status")
  //         .should("equal", 200)
  //     );
  //   });
  //   visitItemsDashboard("front-end");
  //   searchList(`${RUN}-sort`);
  //   chooseDashboardSort("Oldest first");
  //   visibleRowNames(`${RUN}-sort`).then((rows) => expect(rows[rows.length - 1]).to.equal(`${RUN}-sort-a2`));
  //   chooseDashboardSort("Newest first");
  //   visibleRowNames(`${RUN}-sort`).then((rows) => expect(rows[0]).to.equal(`${RUN}-sort-a2`));
  // });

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
    cy.get(itemsDashboardSelector.row(app)).should("be.visible");
  });
});
