import { fake } from "Fixtures/fake";
import { commonWidgetSelector } from "Selectors/common";

const folderUi = {
  addButton: '[data-cy="show-ds-popover-button"]',
  newFolder: '[data-cy="new-folder-ds-select"]',
  name: (id) => `[data-cy="folder-name-${id}"]`,
  menu: (id) => `[data-cy="folder-menu-btn-${id}"]`,
  menuOption: (option, id) => `[data-cy="folder-${option}-btn-${id}"]`,
  renameInput: ".query-rename-input",
  deleteFolderOnly: '[data-cy="confirm-delete-folder"]',
  deleteFolderAndQueries: '[data-cy="delete-folder-and-queries"]',
  queryCard: (name) => `[data-cy="list-query-${name}"]`,
};

const data = {};

const api = (method, path, body) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({ method, url: `${Cypress.env("server_host")}${path}`, headers, body, failOnStatusCode: false })
  );

const foldersOf = (versionId) =>
  api("GET", `/api/data-query-folders?appVersionId=${versionId}`).then((res) => {
    expect(res.status).to.eq(200);
    return res.body;
  });

const addQuery = (queryName) =>
  cy
    .apiAddQueryToApp({
      queryName,
      options: { code: "return 1", hasParamSupport: true, parameters: [] },
      dataSourceName: "runjsdefault",
      dsKind: "runjs",
    })
    .then(() => Cypress.env("query-id"));

const createFolderFromUi = () => {
  cy.intercept("POST", "**/api/data-query-folders").as("createFolder");
  cy.get(folderUi.addButton).click();
  cy.get(folderUi.newFolder).click();
  return cy.wait("@createFolder").then(({ request, response }) => {
    expect(response.statusCode).to.eq(201);
    expect(request.body.appVersionId).to.eq(Cypress.env("editingVersionId"));
    return response.body;
  });
};

const putQueryInFolder = (queryId, folderId) =>
  api("PATCH", "/api/data-query-folders/reorder", {
    childId: queryId,
    childType: "query",
    newIndex: 0,
    parentId: folderId,
  })
    .its("status")
    .should("be.oneOf", [200, 204]);

const openFolderMenu = (folderId, option) => {
  cy.get(folderUi.name(folderId)).realHover();
  cy.get(folderUi.menu(folderId)).click({ force: true });
  cy.get(folderUi.menuOption(option, folderId)).click();
};

const openEditor = () =>
  cy.openApp("", Cypress.env("workspaceId"), Cypress.env("appId"), commonWidgetSelector.draggableWidget("text1"));

describe("App builder - data query folders", () => {
  beforeEach(() => {
    data.appName = `${fake.companyName}-query-folders-${Date.now()}`;
    cy.apiLogin();
    cy.apiCreateApp(data.appName);
    cy.apiAddComponentToApp(data.appName, "text1", {}, "Text", "folders");
    openEditor();
  });

  afterEach(() => {
    cy.apiLogin();
    cy.apiDeleteApp();
  });

  it("should create a query folder from the add menu [ATC-01]", () => {
    createFolderFromUi().then((folder) => {
      expect(folder.name).to.eq("New folder");
      cy.get(folderUi.name(folder.id)).should("have.text", "New folder");
      foldersOf(Cypress.env("editingVersionId"))
        .its("folders")
        .should((folders) => expect(folders.map((f) => f.id)).to.include(folder.id));
    });
  });

  it("should rename a query folder and keep the name after a reload [ATC-02]", () => {
    data.newName = `Reports ${Date.now()}`;
    createFolderFromUi().then((folder) => {
      cy.intercept("PATCH", `**/api/data-query-folders/${folder.id}`).as("renameFolder");
      openFolderMenu(folder.id, "rename");
      cy.get(folderUi.renameInput).clear().type(`${data.newName}{enter}`);

      cy.wait("@renameFolder").then(({ request, response }) => {
        expect(response.statusCode).to.eq(200);
        expect(request.body.name).to.eq(data.newName);
      });
      openEditor();
      cy.get(folderUi.name(folder.id)).should("have.text", data.newName);
    });
  });

  it("should reorder query folders by dragging [ATC-03]", () => {
    createFolderFromUi().then((first) => {
      data.first = first;
    });
    cy.then(() => createFolderFromUi()).then((second) => {
      data.second = second;
    });
    cy.intercept("PATCH", "**/api/data-query-folders/*reorder").as("reorderFolders");

    cy.then(() => {
      cy.get(folderUi.name(data.second.id)).realMouseDown({ position: "center" });
      cy.get(folderUi.name(data.second.id)).realMouseMove(0, 10, { position: "center" });
      cy.get(folderUi.name(data.first.id)).realMouseMove(0, -5, { position: "top" });
      cy.get(folderUi.name(data.first.id)).realMouseUp({ position: "top" });
    });

    cy.wait("@reorderFolders").its("response.statusCode").should("be.oneOf", [200, 204]);
    cy.then(() =>
      foldersOf(Cypress.env("editingVersionId")).then(({ folderMappings, folders }) => {
        const ordered = (folderMappings || folders)
          .filter((item) => [data.first.id, data.second.id].includes(item.childId || item.id))
          .sort((a, b) => (a.index ?? a.position ?? 0) - (b.index ?? b.position ?? 0))
          .map((item) => item.childId || item.id);
        expect(ordered).to.deep.eq([data.second.id, data.first.id]);
      })
    );
  });

  it("should delete a query folder and keep its queries [ATC-04]", () => {
    data.queryName = `keptquery${Date.now()}`;
    addQuery(data.queryName).then((queryId) => {
      data.queryId = queryId;
    });
    createFolderFromUi().then((folder) => {
      data.folderId = folder.id;
      putQueryInFolder(data.queryId, folder.id);
    });
    openEditor();
    cy.intercept("DELETE", "**/api/data-query-folders/*").as("deleteFolder");

    cy.then(() => openFolderMenu(data.folderId, "delete"));
    cy.get(folderUi.deleteFolderOnly).click();

    cy.wait("@deleteFolder").then(({ request, response }) => {
      expect(response.statusCode).to.be.oneOf([200, 204]);
      expect(request.body.mode).to.eq("folder_only");
    });
    cy.get(folderUi.queryCard(data.queryName)).should("be.visible");
    cy.then(() =>
      cy.task("dbConnection", {
        dbconfig: Cypress.env("app_db"),
        sql: `SELECT count(*)::int AS n FROM data_queries WHERE id='${data.queryId}';`,
      })
    ).then((resp) => expect(resp.rows[0].n).to.eq(1));
    cy.then(() => foldersOf(Cypress.env("editingVersionId")))
      .its("folders")
      .should((folders) => expect(folders.map((f) => f.id)).to.not.include(data.folderId));
  });

  it("should delete a query folder together with its queries [ATC-05]", () => {
    data.queryName = `removedquery${Date.now()}`;
    addQuery(data.queryName).then((queryId) => {
      data.queryId = queryId;
    });
    createFolderFromUi().then((folder) => {
      data.folderId = folder.id;
      putQueryInFolder(data.queryId, folder.id);
    });
    openEditor();
    cy.intercept("DELETE", "**/api/data-query-folders/*").as("deleteFolder");

    cy.then(() => openFolderMenu(data.folderId, "delete"));
    cy.get(folderUi.deleteFolderAndQueries).click();

    cy.wait("@deleteFolder").then(({ request, response }) => {
      expect(response.statusCode).to.be.oneOf([200, 204]);
      expect(request.body.mode).to.eq("folder_and_queries");
    });
    cy.get(folderUi.queryCard(data.queryName)).should("not.exist");
    cy.then(() =>
      cy.task("dbConnection", {
        dbconfig: Cypress.env("app_db"),
        sql: `SELECT count(*)::int AS n FROM data_queries WHERE id='${data.queryId}';`,
      })
    ).then((resp) => expect(resp.rows[0].n).to.eq(0));
  });

  // The delete request half fails until the server checks for a released version.
  it("should hide the folder menu on a released version and refuse the delete request [ATC-06]", () => {
    createFolderFromUi().then((folder) => {
      data.folderId = folder.id;
    });
    cy.apiPublishDraftVersion("v1");
    cy.apiReleaseApp(data.appName);
    openEditor();

    cy.then(() => {
      cy.get(folderUi.name(data.folderId)).should("be.visible").realHover();
      cy.get(folderUi.menu(data.folderId)).should("not.exist");
    });
    cy.then(() => api("DELETE", `/api/data-query-folders/${data.folderId}`, { mode: "folder_only" }))
      .its("status")
      .should("be.oneOf", [400, 403]);
  });
});
