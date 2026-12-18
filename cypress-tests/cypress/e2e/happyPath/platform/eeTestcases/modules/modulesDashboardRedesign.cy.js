import {
  itemsDashboardSelector,
  visitItemsDashboard,
  selectDashboardRow,
  pickDashboardFolder,
  listDashboardItems,
  deleteDashboardItems,
  hideQueryDevtools,
} from "Support/utils/platform/itemsDashboard";
import { dashboardRunId } from "Support/utils/workflows/workflowDashboard";
import { cleanupFolders } from "Support/utils/workflows/workFlows";

const RUN = dashboardRunId();

const cleanupRunModules = () =>
  listDashboardItems("module", RUN).then((items) =>
    deleteDashboardItems(items.filter((item) => item.kind !== "folder" && item.name.startsWith(RUN)).map((item) => item.id))
  );

const isPinned = (name) =>
  listDashboardItems("module", name).then((items) => items.find((item) => item.name === name)?.pinned === true);

describe("Modules dashboard - pins, bulk delete and folders (Redesign 2.0)", () => {
  const folders = [];

  beforeEach(() => {
    hideQueryDevtools();
    cy.apiLogin();
    cy.visit("/");
  });

  afterEach(() => {
    cleanupRunModules();
    cleanupFolders(folders.splice(0), ["module"]);
  });

  it("should pin a module from its row, keep it pinned after a reload, and unpin it", () => {
    const first = `${RUN}-pin1`;
    const second = `${RUN}-pin2`;
    cy.apiCreateModule(first);
    cy.apiCreateModule(second);
    visitItemsDashboard("module");
    cy.contains('[role="row"]', second).trigger("mouseover");
    cy.get(itemsDashboardSelector.pinButton(second, "module")).click({ force: true });
    cy.get(itemsDashboardSelector.unpinButton(second, "module")).should("exist");
    isPinned(second).should("equal", true);

    cy.reload();
    cy.get(itemsDashboardSelector.unpinButton(second, "module")).should("exist");
    cy.get('[role="row"]').then(($rows) => {
      const names = [...$rows].map((row) => row.innerText || "");
      const secondIndex = names.findIndex((text) => text.includes(second));
      const firstIndex = names.findIndex((text) => text.includes(first));
      expect(secondIndex, "pinned module is listed above the unpinned one").to.be.lessThan(firstIndex);
    });

    cy.get(itemsDashboardSelector.unpinButton(second, "module")).click({ force: true });
    cy.get(itemsDashboardSelector.pinButton(second, "module")).should("exist");
    isPinned(second).should("equal", false);
  });

  it("should delete two selected modules from the selection bar and keep the unselected one", () => {
    const [a, b, keep] = ["del-a", "del-b", "del-keep"].map((suffix) => `${RUN}-${suffix}`);
    [a, b, keep].forEach((name) => cy.apiCreateModule(name));
    visitItemsDashboard("module");
    selectDashboardRow(a);
    selectDashboardRow(b);
    cy.get(itemsDashboardSelector.selectionBar).contains("button", "Delete").click();
    cy.get('[role="dialog"]').contains(/Delete selected modules\?/i).should("be.visible");
    cy.get('[role="dialog"]').contains(/delete 2 modules/i).should("be.visible");
    cy.get('[role="dialog"]').contains("button", /^Delete modules$/i).click();
    cy.get('[role="dialog"]').should("not.exist");
    cy.contains('[role="row"]', a).should("not.exist");
    cy.contains('[role="row"]', b).should("not.exist");
    cy.contains('[role="row"]', keep).should("be.visible");
    cy.reload();
    cy.contains('[role="row"]', keep).should("be.visible");
    cy.contains('[role="row"]', a).should("not.exist");

    // Copy on the Modules dashboard should say modules; checked last so the delete flow above still runs.
    selectDashboardRow(keep);
    cy.get(itemsDashboardSelector.selectionBar).invoke("text").should("match", /\b1 module\b/);
  });

  it("should move two modules into a module folder and remove one back to the root", () => {
    const folder = `${RUN}-mfold`;
    folders.push(folder);
    const [a, b, keep] = ["mv-a", "mv-b", "mv-keep"].map((suffix) => `${RUN}-${suffix}`);
    cy.apiCreateFolder(folder, "module");
    // Folder actions hide when every row on the page is selected, so one module stays unselected.
    [a, b, keep].forEach((name) => cy.apiCreateModule(name));
    visitItemsDashboard("module");
    selectDashboardRow(a);
    selectDashboardRow(b);
    cy.get(itemsDashboardSelector.selectionBar).contains("button", "Folder").click();
    cy.contains('[role="menuitem"]', "Move to folder").click();
    cy.get('[role="dialog"]').contains(/Move modules to folder/i).should("be.visible");
    pickDashboardFolder(folder);
    cy.get('[role="dialog"]').contains(/Modules to move\s*2/i).should("be.visible");
    cy.intercept("POST", "/api/v2/folder-apps/bulk-move*").as("bulkMove");
    cy.get('[role="dialog"]').contains("button", /^Move modules$/i).click();
    cy.wait("@bulkMove").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.get('[role="dialog"]').should("not.exist");

    cy.get(`[aria-label="Expand ${folder}"]`).click();
    cy.contains('[role="row"]', a).should("be.visible");
    cy.contains('[role="row"]', b).should("be.visible");
    listDashboardItems("module", RUN).then((items) => {
      // The list is flat: a module inside a folder carries its folder.
      const rootNames = items.filter((item) => item.kind !== "folder" && !item.folder).map((item) => item.name);
      expect(rootNames, "moved modules are not at the root").not.to.include.members([a, b]);
    });

    selectDashboardRow(a);
    cy.get(itemsDashboardSelector.selectionBar).contains("button", "Folder").click();
    cy.contains('[role="menuitem"]', "Remove from folder").click();
    cy.intercept("POST", "/api/v2/folder-apps/bulk-remove*").as("bulkRemove");
    cy.get('[role="dialog"]').contains("button", "Remove from folder").click();
    cy.wait("@bulkRemove").its("response.statusCode").should("be.oneOf", [200, 201]);
    cy.get('[role="dialog"]').should("not.exist");
    listDashboardItems("module", RUN).then((items) => {
      // The list is flat: a module inside a folder carries its folder.
      const rootNames = items.filter((item) => item.kind !== "folder" && !item.folder).map((item) => item.name);
      expect(rootNames, "removed module is back at the root").to.include(a);
      expect(rootNames, "the other stays in the folder").not.to.include(b);
    });
  });
});
