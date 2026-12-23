import { dashboardCyName } from "Selectors/common";

const ROW_ACTION_IDS = {
  "Customize icon": "customize-icon",
  "View analytics": "usage-analytics",
  "Remove from folder": "remove-from-folder",
  "Move to folder": "move",
};
const SORT_OPTION_IDS = {
  "A → Z": "name-asc",
  "Z → A": "name-desc",
  "Newest first": "modified-desc",
  "Oldest first": "modified-asc",
  "Latest first": "activity-desc",
  "Earliest first": "activity-asc",
};
// Other row menu ids are the label's first word: "Rename app" is rename, "Unpin app" is pin.
const rowActionId = (label) => ROW_ACTION_IDS[label] || label.split(" ")[0].toLowerCase().replace("unpin", "pin");

// Rows, pins, menus and the selection bar carry data-cy built from item names; the pin and expand toggles share one hook for both states, so their state is read from aria attributes.
/**
 * @tjType   itemsDashboard.selectors
 * @tjBlock  shared
 * @tjUsage  cy.get(itemsDashboardSelector.searchInput)
 */
export const itemsDashboardSelector = {
  rowCheckbox: (name) => `[data-cy="${dashboardCyName(name)}-select-checkbox"]`,
  row: (name) => `[data-cy="${dashboardCyName(name)}-row"]`,
  card: (name) => `[data-cy="${dashboardCyName(name)}-card"]`,
  anyRow: '[data-cy$="-row"]',
  anyRowCheckbox: '[data-cy$="-select-checkbox"]',
  pinButton: (name) => `[data-cy="${dashboardCyName(name)}-pin-button"][aria-label^="Pin "]`,
  unpinButton: (name) => `[data-cy="${dashboardCyName(name)}-pin-button"][aria-label^="Unpin "]`,
  selectionBar: '[data-cy="selection-bar"]',
  viewTabs: '[data-cy="view-tabs"]',
  viewTab: { "List view": '[data-cy="view-tab-list"]', "Grid view": '[data-cy="view-tab-grid"]' },
  viewPanel: { list: '[data-cy="view-panel-list"]', grid: '[data-cy="view-panel-grid"]' },
  sortTrigger: '[data-cy="sort-menu-button"]',
  sortOption: (label) => `[data-cy="sort-option-${SORT_OPTION_IDS[label]}"]`,
  folderPicker: '[data-cy="folder-picker-input"]',
  folderOption: (name) => `[data-cy="folder-option-${dashboardCyName(name)}"]`,
  bulkMoveButton: '[data-cy="bulk-move-button"]',
  bulkRemoveButton: '[data-cy="bulk-remove-button"]',
  bulkDeleteButton: '[data-cy="bulk-delete-button"]',
  selectionBarDelete: '[data-cy="selection-bar-delete-button"]',
  selectionBarClear: '[data-cy="selection-bar-clear-button"]',
  selectionBarFolder: '[data-cy="selection-bar-folder-button"]',
  selectionBarFolderMove: '[data-cy="selection-bar-folder-move"]',
  selectionBarFolderRemove: '[data-cy="selection-bar-folder-remove"]',
  grid: '[data-cy="items-list"]',
  gridList: '[data-cy="grid-list"]',
  emptyState: '[data-cy="dashboard-no-apps"]',
  rowMenuButton: (name) => `[data-cy="${dashboardCyName(name)}-row-menu-button"]`,
  rowViewButton: (name) => `[data-cy="${dashboardCyName(name)}-open-button"]`,
  anyExpandToggle: '[data-cy$="-expand-toggle"]',
  expandFolderButton: (name) => `[data-cy="${dashboardCyName(name)}-expand-toggle"][aria-expanded="false"]`,
  collapseFolderButton: (name) => `[data-cy="${dashboardCyName(name)}-expand-toggle"][aria-expanded="true"]`,
  rowMenuItem: '[role="menuitem"]',
  rowMenuAction: (label) => `[role="menu"] [data-cy$="-menu-${rowActionId(label)}"]`,
  // Row quick actions (shown on hover).
  rowEditButton: '[data-cy$="-edit-button"]',
  rowLaunchButton: '[data-cy$="-launch-button"]',
  rowPreviewButton: '[data-cy="preview-button"]',
  rowModuleViewButton: '[data-cy$="-view-button"]',
  searchInput: '[data-cy="search-input"]',
  addNewItemButton: '[data-cy="add-new-blank-app"]',
  addNewFolderButton: '[data-cy="add-new-folder"]',
  headerMoreActions: '[data-cy="page-header-more-actions"]',
  importFromDeviceOption: '[data-cy="more-actions-import-from-device"]',
  importFileInput: '[data-cy="import-option-input"]',
  folderNameInput: '[data-cy="folder-name-input"]',
  createFolderButton: '[data-cy="create-folder-button"]',
  renameFolderButton: '[data-cy="rename-folder-button"]',
  deleteFolderButton: '[data-cy="delete-folder-button"]',
  moveToFolderButton: '[data-cy="add-to-folder-button"]',
  removeFromFolderButton: '[data-cy="remove-app-from-folder-button"]',
  dialogCancelButton: '[role="dialog"] [data-cy="cancel-button"]',
  dialogMessage: '[role="dialog"] [data-cy="modal-message"]',
};

const DASHBOARD_PATH = { "front-end": "", module: "/modules" };

/**
 * @tjType   itemsDashboard.visit
 * @tjBlock  shared
 * @tjUsage  visitItemsDashboard("module")
 */
export const visitItemsDashboard = (appType = "front-end", search = "") => {
  cy.intercept({ method: "GET", pathname: "/api/v2/apps", query: { type: appType } }).as(`items-${appType}`);
  cy.visit(`/${Cypress.env("workspaceId")}${DASHBOARD_PATH[appType]}${search}`);
  cy.wait(`@items-${appType}`, { timeout: 90000 }).its("response.statusCode").should("eq", 200);
  // List view: the table stops being busy and its rows have text. Grid view: the card grid is rendered. No items: the empty state.
  cy.get("body").should(($body) => {
    if ($body.find(itemsDashboardSelector.emptyState).length) return;
    const cards = $body.find(itemsDashboardSelector.gridList);
    const table = $body.find(itemsDashboardSelector.grid)[0];
    const listLoaded = table && table.getAttribute("aria-busy") === "false";
    expect(cards.length > 0 || listLoaded, "list or card grid loaded").to.eq(true);
    if (!cards.length) {
      const rows = [...$body.find(itemsDashboardSelector.anyRow)];
      expect(rows.every((row) => (row.innerText || "").trim().length > 0), "no skeleton rows left").to.eq(true);
    }
  });
};

/**
 * @tjType   dashboardView.choose
 * @tjBlock  shared
 * @tjUsage  chooseDashboardView("Grid view")
 */
export const chooseDashboardView = (label) => {
  cy.get(itemsDashboardSelector.viewTab[label]).click();
  cy.get(itemsDashboardSelector.viewTab[label]).should("have.attr", "data-state", "active");
};

/**
 * @tjType   dashboardSort.choose
 * @tjBlock  shared
 * @tjUsage  chooseDashboardSort("A → Z")
 */
export const chooseDashboardSort = (label) => {
  cy.get(itemsDashboardSelector.sortTrigger).click();
  // "Reset" is the menu header's action and has no hook.
  if (SORT_OPTION_IDS[label]) cy.get(itemsDashboardSelector.sortOption(label)).click();
  else cy.contains("button", new RegExp(`^${label}$`)).click();
  cy.get("body").then(($body) => {
    if ($body.find('[role="menu"]').length) cy.get("body").type("{esc}");
  });
};

/**
 * @tjType   dashboardRows.read
 * @tjBlock  shared
 * @tjUsage  visibleRowNames(prefix)
 */
export const visibleRowNames = (prefix) =>
  cy.get(itemsDashboardSelector.anyRow).then(($rows) =>
    [...$rows]
      .map((row) => (row.innerText || "").split("\n")[0].trim())
      .filter((text) => text.startsWith(prefix))
  );

/**
 * @tjType   dashboardRow.select
 * @tjBlock  shared
 * @tjUsage  selectDashboardRow(appName)
 */
export const selectDashboardRow = (name) => {
  cy.get(itemsDashboardSelector.rowCheckbox(name)).click({ force: true });
  cy.get(itemsDashboardSelector.rowCheckbox(name)).should("have.attr", "aria-checked", "true");
};

/**
 * @tjType   folderPicker.open
 * @tjBlock  shared
 * @tjUsage  openFolderPicker()
 */
export const openFolderPicker = () =>
  cy.get(itemsDashboardSelector.folderPicker).then(($input) => {
    // A second click on an open combobox closes it.
    if ($input.attr("aria-expanded") !== "true") cy.wrap($input).click();
  });

/**
 * @tjType   dashboardFolder.pick
 * @tjBlock  shared
 * @tjUsage  pickDashboardFolder(folderName)
 */
export const pickDashboardFolder = (folder) => {
  openFolderPicker();
  // Typed text is cut when the folder list refetches, so the listed option is clicked instead; the click does not wait for the option to settle.
  cy.get(itemsDashboardSelector.folderOption(folder), { timeout: 20000 }).should("be.visible").click({ force: true });
  cy.get(itemsDashboardSelector.folderPicker).should("have.value", folder);
};

/**
 * @tjType   dashboardItems.list
 * @tjBlock  shared
 * @tjUsage  listDashboardItems("module", prefix)
 */
export const listDashboardItems = (appType, search) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        url: `${Cypress.env("server_host")}/api/v2/apps`,
        qs: { type: appType, search, page: 1, page_size: 50 },
        headers,
      })
      .its("body.items")
  );

/**
 * @tjType   dashboardItems.delete
 * @tjBlock  shared
 * @tjUsage  deleteDashboardItems(ids)
 */
export const deleteDashboardItems = (ids = []) =>
  cy.getAuthHeaders().then((headers) =>
    ids.forEach((id) =>
      cy.request({
        method: "DELETE",
        url: `${Cypress.env("server_host")}/api/apps/${id}`,
        headers,
        failOnStatusCode: false,
        log: false,
      })
    )
  );

// dev server only: the React Query devtools button floats over drawer/dialog buttons; hide it for this test
/**
 * @tjType   queryDevtools.hide
 * @tjBlock  shared
 * @tjUsage  hideQueryDevtools()
 */
export const hideQueryDevtools = () => {
  cy.on("window:load", (win) => {
    const style = win.document.createElement("style");
    style.textContent =
      '.tsqd-open-btn-container, .tsqd-parent-container, button[aria-label="Open Tanstack query devtools"] { display: none !important; }';
    win.document.head.appendChild(style);
  });
};

/**
 * @tjType   dashboardRow.get
 * @tjBlock  shared
 * @tjUsage  dashboardRow(appName)
 */
export const dashboardRow = (name) =>
  cy.get(itemsDashboardSelector.row(name), { timeout: 20000 });

/**
 * @tjType   rowMenu.open
 * @tjBlock  shared
 * @tjUsage  openRowMenu(appName)
 */
export const openRowMenu = (name) => {
  dashboardRow(name).realHover();
  cy.get(itemsDashboardSelector.rowMenuButton(name)).should("be.visible").click();
  cy.get('[role="menu"]').should("be.visible");
};

/**
 * @tjType   rowAction.choose
 * @tjBlock  shared
 * @tjUsage  chooseRowAction(appName, "Move to folder")
 */
export const chooseRowAction = (name, label) => {
  openRowMenu(name);
  cy.get(itemsDashboardSelector.rowMenuAction(label)).click();
};

/**
 * @tjType   rowMenuLabels.read
 * @tjBlock  shared
 * @tjUsage  rowMenuLabels(appName)
 */
export const rowMenuLabels = (name) => {
  openRowMenu(name);
  return cy
    .get(itemsDashboardSelector.rowMenuItem)
    .then(($items) => [...$items].map((item) => item.innerText.trim()));
};

/**
 * @tjType   dashboard.search
 * @tjBlock  shared
 * @tjUsage  searchDashboard(appName)
 */
export const searchDashboard = (text) => {
  cy.get(itemsDashboardSelector.searchInput).clear();
  if (text) cy.get(itemsDashboardSelector.searchInput).type(text);
};

/**
 * @tjType   dashboardFolder.create
 * @tjBlock  shared
 * @tjUsage  createDashboardFolder(folderName)
 */
export const createDashboardFolder = (folderName) => {
  cy.intercept("POST", "/api/folders").as("folderCreated");
  cy.get(itemsDashboardSelector.addNewFolderButton).click();
  cy.get(itemsDashboardSelector.folderNameInput).clear().type(folderName);
  cy.get(itemsDashboardSelector.createFolderButton).should("be.enabled").click();
  cy.wait("@folderCreated").its("response.statusCode").should("be.oneOf", [200, 201]);
  cy.get('[role="dialog"]').should("not.exist");
  dashboardRow(folderName).should("be.visible");
};

/**
 * @tjType   dashboardFolder.expand
 * @tjBlock  shared
 * @tjUsage  expandDashboardFolder(folderName)
 */
export const expandDashboardFolder = (folderName) => {
  dashboardRow(folderName).then(($row) => {
    if ($row.attr("aria-expanded") !== "true") {
      cy.get(itemsDashboardSelector.expandFolderButton(folderName)).click();
    }
  });
  dashboardRow(folderName).should("have.attr", "aria-expanded", "true");
};

/**
 * @tjType   dashboardFolder.delete
 * @tjBlock  shared
 * @tjUsage  deleteDashboardFolder(folderName)
 */
export const deleteDashboardFolder = (folderName) => {
  cy.intercept("DELETE", "/api/folders/*").as("dashboardFolderDeleted");
  chooseRowAction(folderName, "Delete folder");
  cy.get(itemsDashboardSelector.deleteFolderButton).click();
  cy.wait("@dashboardFolderDeleted");
  cy.get('[role="dialog"]').should("not.exist");
};

/**
 * @tjType   itemToFolder.move
 * @tjBlock  shared
 * @tjUsage  moveItemToFolder(appName, folderName)
 */
export const moveItemToFolder = (itemName, folderName) => {
  chooseRowAction(itemName, "Move to folder");
  pickDashboardFolder(folderName);
  cy.get(itemsDashboardSelector.moveToFolderButton).should("be.enabled").click();
  cy.get('[role="dialog"]').should("not.exist");
};

/**
 * @tjType   itemFromFolder.remove
 * @tjBlock  shared
 * @tjUsage  removeItemFromFolder(appName)
 */
export const removeItemFromFolder = (itemName) => {
  chooseRowAction(itemName, "Remove from folder");
  cy.get(itemsDashboardSelector.removeFromFolderButton).click();
  cy.get('[role="dialog"]').should("not.exist");
};

/**
 * @tjType   item.import
 * @tjBlock  shared
 * @tjUsage  importItemFromDevice("cypress/fixtures/templates/app.json")
 */
export const importItemFromDevice = (fixture) => {
  cy.get(itemsDashboardSelector.headerMoreActions).click();
  cy.get(itemsDashboardSelector.importFromDeviceOption).should("be.visible").click();
  cy.get(itemsDashboardSelector.importFileInput).selectFile(fixture, { force: true });
};
