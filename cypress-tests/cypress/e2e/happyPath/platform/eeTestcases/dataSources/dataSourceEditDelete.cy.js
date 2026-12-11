import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { dataSourceFolderSelectors as dsFolder } from "Selectors/platform/dataSourceFolders";
import { apiAddUserToGroup, apiCreateGroup } from "Support/utils/manageGroups";
import { openDataSourcesList } from "Support/utils/platform/dataSourceFolders";
import {
  createSpecWorkspace,
  archiveSpecWorkspace,
  loginAsAdmin,
  loginAsUser,
} from "Support/utils/platform/customGroupGranularAccess";

const urlField = dataSourceSelector.baseUrlTextField;
const data = {};

const api = (method, path, body) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({ method, url: `${Cypress.env("server_host")}${path}`, headers, body, failOnStatusCode: false })
  );

const savedOptions = (dataSourceId) =>
  cy
    .task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `SELECT ae.name AS env, dso.options->'url'->>'value' AS url FROM data_source_options dso JOIN app_environments ae ON ae.id = dso.environment_id WHERE dso.data_source_id='${dataSourceId}';`,
    })
    .then((resp) => Object.fromEntries(resp.rows.map((row) => [row.env, row.url])));

const openDataSource = (name) => {
  openDataSourcesList();
  cy.get(dsFolder.dataSourceRow(name)).click();
  cy.get(dataSourceSelector.dsNameInputField).should("be.visible");
};

const saveDataSource = () => {
  cy.get(dataSourceSelector.buttonSave).click();
  return cy.wait("@updateDataSource");
};

const deleteFromList = (name) => {
  openDataSourcesList();
  cy.get(dsFolder.dataSourceRow(name)).realHover();
  cy.get(dsFolder.strayDataSourceDeleteButton(name)).click({ force: true });
  cy.get(commonSelectors.yesButton).click();
};

describe("Data sources - edit, delete and per-environment values", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.dataSourceName = `ds-edit-${stamp}`;
    createSpecWorkspace("ds-edit");
    loginAsAdmin();
    cy.apiCreateGlobalDataSource(data.dataSourceName).then((id) => {
      data.dataSourceId = id;
    });
    cy.intercept("PUT", "**/api/data-sources/*").as("updateDataSource");
  });

  afterEach(() => {
    archiveSpecWorkspace();
  });

  it("should edit a data source's name and settings and keep them after a reload [ATC-01]", () => {
    data.newName = `${data.dataSourceName}-renamed`;
    data.newUrl = "https://example.org/edited";
    openDataSource(data.dataSourceName);

    cy.get(dataSourceSelector.dsNameInputField).clear().type(data.newName);
    cy.get(urlField).clear().type(data.newUrl);
    saveDataSource().then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.name).to.eq(data.newName);
      expect(JSON.stringify(request.body.options)).to.include(data.newUrl);
    });

    cy.reload();
    cy.get(dataSourceSelector.dsNameInputField).should("have.value", data.newName);
    cy.get(urlField).should("have.value", data.newUrl);
    cy.then(() => savedOptions(data.dataSourceId)).its("development").should("eq", data.newUrl);
  });

  it("should delete an unused data source [ATC-02]", () => {
    cy.intercept("DELETE", "**/api/data-sources/*").as("deleteDataSource");
    deleteFromList(data.dataSourceName);

    cy.wait("@deleteDataSource").its("response.statusCode").should("eq", 200);
    cy.get(dsFolder.dataSourceRow(data.dataSourceName)).should("not.exist");
    cy.task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `SELECT count(*)::int AS n FROM data_sources WHERE id='${data.dataSourceId}';`,
    }).then((resp) => expect(resp.rows[0].n).to.eq(0));
  });

  it("should keep separate values on each environment tab [ATC-03]", () => {
    const urls = {
      development: "https://dev.example.com",
      staging: "https://staging.example.com",
      production: "https://prod.example.com",
    };
    openDataSource(data.dataSourceName);

    Object.entries(urls).forEach(([env, url]) => {
      cy.get(`[data-cy="${env}-label"]`).click();
      cy.get(urlField).clear().type(url);
      saveDataSource().then(({ request, response }) => {
        expect(response.statusCode).to.eq(200);
        expect(request.url).to.include("environment_id=");
        expect(JSON.stringify(request.body.options)).to.include(url);
      });
    });

    cy.reload();
    Object.entries(urls).forEach(([env, url]) => {
      cy.get(`[data-cy="${env}-label"]`).click();
      cy.get(urlField).should("have.value", url);
    });
    cy.then(() => savedOptions(data.dataSourceId)).should("deep.eq", urls);
  });

  it("should let a create holder add and edit but not delete, and a delete holder delete [ATC-04]", () => {
    const stamp = Date.now();
    data.creatorEmail = `ds-creator-${stamp}@example.com`;
    data.deleterEmail = `ds-deleter-${stamp}@example.com`;
    data.createdName = `ds-created-${stamp}`;

    cy.apiUpdateGroupPermission("builder", { dataSourceCreate: false, dataSourceDelete: false });
    apiCreateGroup(`ds-create-${stamp}`).then((groupId) => {
      cy.apiUpdateGroupPermission(`ds-create-${stamp}`, { appCreate: true, dataSourceCreate: true });
      data.createGroupId = groupId;
    });
    apiCreateGroup(`ds-delete-${stamp}`).then((groupId) => {
      cy.apiUpdateGroupPermission(`ds-delete-${stamp}`, { appCreate: true, dataSourceDelete: true });
      data.deleteGroupId = groupId;
    });
    cy.then(() =>
      cy.apiFullUserOnboarding(fake.firstName, data.creatorEmail, "builder", "password", Cypress.env("workspaceSlug"))
    );
    cy.then(() =>
      cy.apiFullUserOnboarding(fake.firstName, data.deleterEmail, "builder", "password", Cypress.env("workspaceSlug"))
    );
    cy.then(() => apiAddUserToGroup(data.createGroupId, data.creatorEmail));
    cy.then(() => apiAddUserToGroup(data.deleteGroupId, data.deleterEmail));

    loginAsUser(data.creatorEmail);
    cy.apiCreateGlobalDataSource(data.createdName).then((id) => {
      data.createdId = id;
    });
    cy.then(() => api("PUT", `/api/data-sources/${data.createdId}`, { name: `${data.createdName}-x`, options: [] }))
      .its("status")
      .should("eq", 200);
    openDataSourcesList();
    cy.get(dsFolder.dataSourceRow(`${data.createdName}-x`)).realHover();
    cy.get(dsFolder.strayDataSourceDeleteButton(`${data.createdName}-x`)).should("not.exist");
    cy.then(() => api("DELETE", `/api/data-sources/${data.createdId}`))
      .its("status")
      .should("eq", 403);

    loginAsUser(data.deleterEmail);
    cy.intercept("DELETE", "**/api/data-sources/*").as("deleteDataSource");
    cy.then(() => deleteFromList(`${data.createdName}-x`));
    cy.wait("@deleteDataSource").its("response.statusCode").should("eq", 200);
  });
});
