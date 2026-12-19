import { fake } from "Fixtures/fake";
import {
  chooseRowAction,
  createDashboardFolder,
  dashboardRow,
  deleteDashboardFolder,
  expandDashboardFolder,
  itemsDashboardSelector,
  visitItemsDashboard,
} from "Support/utils/platform/itemsDashboard";
import {
  cleanupFolders,
  cleanupWorkflows,
  moveWorkflowToFolder,
  openWorkflowsDashboard,
  removeWorkflowFromFolder,
} from "Support/utils/workflows/workFlows";
import { workflowsText } from "Texts/platform/workflows";

const data = {};

// Folders and workflows share one tree: a folder row expands to list its workflows one level down.
const noRow = (name) => cy.get(itemsDashboardSelector.rowCheckbox(name)).should("not.exist");
const emptyFolderRow = () => cy.contains('[role="row"]', workflowsText.emptyWorkflowFolderText);

describe("Workflows - folders and folder movement", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = fake.lastName.toLowerCase().replaceAll("[^A-Za-z]", "");
    data.folderName = `${data.workflowName}folder`;
    data.updatedFolderName = `${data.workflowName}renamedfolder`;
    data.appName = `${data.workflowName}app`;
    cy.intercept("DELETE", "/api/folders/*").as("folderDeleted");
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
    cleanupFolders([data.folderName, data.updatedFolderName], ["workflow", "front-end"]);
  });

  it("A workflow folder can be created and is listed on the workflows dashboard", () => {
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);

    dashboardRow(data.folderName).should("be.visible");

    cy.reload();
    dashboardRow(data.folderName).should("exist");
  });

  it("Closing or cancelling the create-folder modal creates nothing", () => {
    openWorkflowsDashboard();

    // Close path: Escape dismisses the dialog.
    cy.get(itemsDashboardSelector.addNewFolderButton).click();
    cy.get('[data-cy="create-folder-title"]')
      .invoke("text")
      .then((title) => expect(title.trim()).to.eq("Create folder"));
    cy.get(itemsDashboardSelector.folderNameInput).should("be.visible");
    cy.get(itemsDashboardSelector.createFolderButton).should("be.disabled");
    cy.get(itemsDashboardSelector.folderNameInput).type(data.folderName);
    cy.get(itemsDashboardSelector.folderNameInput).type("{esc}");
    cy.get('[role="dialog"]').should("not.exist");
    noRow(data.folderName);

    // Cancel path, with a name typed in.
    cy.get(itemsDashboardSelector.addNewFolderButton).click();
    cy.get(itemsDashboardSelector.folderNameInput).clear().type(data.folderName);
    cy.get(itemsDashboardSelector.dialogCancelButton).click();
    cy.get('[role="dialog"]').should("not.exist");
    noRow(data.folderName);
  });

  it("A workflow folder can be renamed and the new name persists", () => {
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);

    // Cancelling the edit must not rename.
    chooseRowAction(data.folderName, "Rename folder");
    cy.get(itemsDashboardSelector.folderNameInput).clear().type(data.updatedFolderName);
    cy.get(itemsDashboardSelector.dialogCancelButton).click();
    cy.get('[role="dialog"]').should("not.exist");
    noRow(data.updatedFolderName);

    // Submitting renames and persists.
    chooseRowAction(data.folderName, "Rename folder");
    cy.get(itemsDashboardSelector.folderNameInput).clear().type(data.updatedFolderName);
    cy.get(itemsDashboardSelector.renameFolderButton).should("be.enabled").click();
    cy.get('[role="dialog"]').should("not.exist");
    dashboardRow(data.updatedFolderName).should("be.visible");
    cy.reload();
    dashboardRow(data.updatedFolderName).should("be.visible");
    noRow(data.folderName);
  });

  it("Deleting a workflow folder asks for confirmation and removes it on confirm", () => {
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);

    chooseRowAction(data.folderName, "Delete folder");
    cy.get('[role="dialog"]')
      .should("be.visible")
      .and("contain.text", workflowsText.folderDeleteTitle(data.folderName));
    cy.get(itemsDashboardSelector.dialogMessage).should("contain.text", workflowsText.folderDeleteBody);

    // Cancelling keeps the folder.
    cy.get(itemsDashboardSelector.dialogCancelButton).click();
    cy.get('[role="dialog"]').should("not.exist");
    dashboardRow(data.folderName).should("be.visible");

    // Confirming removes it.
    deleteDashboardFolder(data.folderName);
    noRow(data.folderName);
  });

  it("Deleting a folder does not delete the workflows inside it", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);
    moveWorkflowToFolder(data.workflowName, data.folderName);

    deleteDashboardFolder(data.folderName);

    // The workflow must survive its folder, back at the top level.
    noRow(data.folderName);
    dashboardRow(data.workflowName).should("have.attr", "aria-level", "1");
    cy.reload();
    dashboardRow(data.workflowName).should("exist");
  });

  it("A workflow can be moved into a folder and appears inside it", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);

    moveWorkflowToFolder(data.workflowName, data.folderName);

    // Expanding the folder lists the workflow one level down.
    expandDashboardFolder(data.folderName);
    dashboardRow(data.workflowName).should("have.attr", "aria-level", "2");
    cy.reload();
    expandDashboardFolder(data.folderName);
    dashboardRow(data.workflowName).should("have.attr", "aria-level", "2");
  });

  it("A workflow can be removed from a folder and returns to the unfiled list", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);
    moveWorkflowToFolder(data.workflowName, data.folderName);

    // Remove from folder is offered on the workflow's row inside the expanded folder.
    expandDashboardFolder(data.folderName);
    removeWorkflowFromFolder(data.workflowName);

    emptyFolderRow().should("be.visible");
    dashboardRow(data.workflowName).should("have.attr", "aria-level", "1");
  });

  it("An empty folder shows the empty-folder message and membership is listed under it", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);

    // Empty folder: the expanded folder shows the empty state and no member row.
    expandDashboardFolder(data.folderName);
    emptyFolderRow().should("be.visible");
    dashboardRow(data.workflowName).should("have.attr", "aria-level", "1");

    moveWorkflowToFolder(data.workflowName, data.folderName);
    expandDashboardFolder(data.folderName);
    dashboardRow(data.workflowName).should("have.attr", "aria-level", "2");
    cy.contains('[role="row"]', workflowsText.emptyWorkflowFolderText).should("not.exist");
  });

  it("Deleting a workflow inside a folder leaves the folder empty", () => {
    cy.apiCreateWorkflow(data.workflowName);
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);
    moveWorkflowToFolder(data.workflowName, data.folderName);
    expandDashboardFolder(data.folderName);
    dashboardRow(data.workflowName).should("have.attr", "aria-level", "2");

    // Delete the workflow itself, not just its membership.
    cy.apiDeleteWorkflow(data.workflowName);
    cy.reload();

    expandDashboardFolder(data.folderName);
    emptyFolderRow().should("be.visible");
    noRow(data.workflowName);
  });

  it("Workflow folders and app folders do not appear in each other's dashboards", () => {
    // Folder listing is scoped by type, so a scoping regression would cross-list
    // folders between the two dashboards.
    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);

    visitItemsDashboard("front-end");
    noRow(data.folderName);

    openWorkflowsDashboard();
    dashboardRow(data.folderName).should("exist");
  });

  it("An app folder and a workflow folder may share the same name", () => {
    // Folder-name uniqueness is scoped per type, so the same name is legal
    // across apps and workflows and must not be rejected.
    visitItemsDashboard("front-end");
    createDashboardFolder(data.folderName);

    openWorkflowsDashboard();
    createDashboardFolder(data.folderName);
    dashboardRow(data.folderName).should("be.visible");
  });
});
