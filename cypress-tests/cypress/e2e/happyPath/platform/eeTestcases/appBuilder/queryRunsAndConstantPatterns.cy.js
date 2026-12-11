import { fake } from "Fixtures/fake";
import { commonSelectors, commonWidgetSelector } from "Selectors/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { workspaceConstantsSelectors } from "Selectors/platform/workspaceConstants";
import {
  findConstantByName,
  deleteConstantFromAllEnvironmentsByName,
} from "Support/utils/platform/apiUtils/apiWSConstants";

const data = {};

const sql = (query) => cy.task("dbConnection", { dbconfig: Cypress.env("app_db"), sql: query });

const savedQueryCode = (queryId) =>
  sql(`SELECT options->>'code' AS code FROM data_queries WHERE id='${queryId}';`).then((resp) => resp.rows[0].code);

const openEditor = () =>
  cy.openApp("", Cypress.env("workspaceId"), Cypress.env("appId"), commonWidgetSelector.draggableWidget("text1"));

const createPostgresDataSource = (name) =>
  cy.apiCreateDataSource(
    `${Cypress.env("server_host")}/api/data-sources`,
    name,
    "postgresql",
    [
      { key: "connection_type", value: "manual", encrypted: false },
      { key: "host", value: Cypress.env("pg_host"), encrypted: false },
      { key: "port", value: 5432, encrypted: false },
      { key: "database", value: Cypress.env("pg_database") || Cypress.env("pg_user"), encrypted: false },
      { key: "ssl_enabled", value: false, encrypted: false },
      { key: "ssl_certificate", value: "none", encrypted: false },
      { key: "username", value: Cypress.env("pg_user"), encrypted: false },
      { key: "password", value: Cypress.env("pg_password"), encrypted: true },
      { key: "ca_cert", value: null, encrypted: true },
      { key: "client_key", value: null, encrypted: true },
      { key: "client_cert", value: null, encrypted: true },
      { key: "root_cert", value: null, encrypted: true },
      { key: "connection_string", value: null, encrypted: true },
    ],
    true
  );

describe("App builder - query runs on saved versions and constants with dollar patterns", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.appName = `${fake.companyName}-saved-run-${stamp}`;
    data.constantName = `dollar${stamp}`;
    data.constantValue = "price $& and $$ total";
    cy.apiLogin();
    cy.apiCreateApp(data.appName);
    cy.apiAddComponentToApp(data.appName, "text1", {}, "Text", "saved");
  });

  afterEach(() => {
    cy.apiLogin();
    deleteConstantFromAllEnvironmentsByName(data.constantName);
    cy.apiDeleteApp();
  });

  // Expected to fail until runs on a saved version stop saving the posted options.
  it("should run a query on a saved version without changing it [ATC-01]", () => {
    cy.apiAddQueryToApp({
      queryName: "savedquery",
      options: { code: "return 1", hasParamSupport: true, parameters: [] },
      dataSourceName: "runjsdefault",
      dsKind: "runjs",
    });
    cy.then(() => {
      data.queryId = Cypress.env("query-id");
    });
    openEditor();
    cy.apiPublishDraftVersion("v1").then(() => {
      data.versionId = Cypress.env("editingVersionId");
    });
    openEditor();

    cy.intercept("POST", "**/api/data-queries/*/versions/*/run/*").as("runQuery");
    cy.get('[data-cy="list-query-savedquery"]').click();
    cy.get(dataSourceSelector.queryCreateAndRunButton).click();
    cy.wait("@runQuery").then(({ request, response }) => {
      expect(response.statusCode).to.be.oneOf([200, 201]);
      data.environmentId = request.url.split("/run/")[1].split("?")[0];
    });

    cy.then(() =>
      cy.getAuthHeaders().then((headers) =>
        cy.request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/data-queries/${data.queryId}/versions/${data.versionId}/run/${data.environmentId}`,
          headers,
          body: { options: { code: "return 2", hasParamSupport: true, parameters: [] } },
          failOnStatusCode: false,
        })
      )
    );

    cy.then(() => savedQueryCode(data.queryId)).should("eq", "return 1");
    openEditor();
    cy.get('[data-cy="list-query-savedquery"]').click();
    cy.get(".cm-content").should("contain.text", "return 1").and("not.contain.text", "return 2");
  });

  it("should store and show a constant holding $& and $$ unchanged [ATC-02]", () => {
    cy.intercept("POST", "**/api/organization-constants").as("createConstant");
    cy.visit(`/${Cypress.env("workspaceSlug")}/workspace-constants`);

    cy.get(workspaceConstantsSelectors.addNewConstantButton).click();
    cy.clearAndType(commonSelectors.workspaceConstantNameInput, data.constantName);
    cy.get(commonSelectors.workspaceConstantValueInput).click();
    cy.get(commonSelectors.workspaceConstantValueInput).clear().type(data.constantValue, { parseSpecialCharSequences: false });
    cy.get(workspaceConstantsSelectors.addConstantButton).click();

    cy.wait("@createConstant").then(({ request, response }) => {
      expect(response.statusCode).to.eq(201);
      expect(request.body.value).to.eq(data.constantValue);
    });
    cy.get(workspaceConstantsSelectors.constantValue(data.constantName)).should("have.text", data.constantValue);
    findConstantByName(data.constantName).then((constant) => {
      const values = (constant.values || []).map((v) => v.value);
      expect(values).to.include(data.constantValue);
    });
  });

  // Expected to fail until the query resolver stops treating $& and $$ as replacement patterns.
  it("should resolve a constant holding $& and $$ to the same value inside a query [ATC-03]", () => {
    data.dataSourceName = `cypress-dollar-${Date.now()}`;
    cy.apiCreateWorkspaceConstant(data.constantName, data.constantValue, ["Global"], [
      "development",
      "staging",
      "production",
    ]);
    createPostgresDataSource(data.dataSourceName);
    cy.apiAddQueryToApp({
      queryName: "dollarquery",
      options: {
        mode: "sql",
        transformationLanguage: "javascript",
        enableTransformation: false,
        query: `SELECT '{{constants.${data.constantName}}}' AS value;`,
      },
      dataSourceName: data.dataSourceName,
      dsKind: "postgresql",
    });
    openEditor();

    cy.intercept("POST", "**/api/data-queries/*/versions/*/run/*").as("runQuery");
    cy.get('[data-cy="list-query-dollarquery"]').click();
    cy.get(dataSourceSelector.queryCreateAndRunButton).click();
    cy.wait("@runQuery").then(({ response }) => {
      expect(response.statusCode).to.be.oneOf([200, 201]);
      expect(response.body.data[0].value).to.eq(data.constantValue);
    });
    cy.then(() => cy.apiDeleteDataSource(data.dataSourceName));
  });
});
