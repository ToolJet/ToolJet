const themeSelectors = {
  createButton: '[data-cy="create-new-theme-button"]',
  nameInput: 'input[placeholder="New custom theme"]',
  saveButton: '[data-cy="save-button"]',
  listItem: (name) => `[data-cy="${name.toLowerCase().replace(/\s+/g, "-")}-list-item"]`,
  optionsButton: '[data-cy="groups-list-option-button"]',
  cardOption: (label) => `[data-cy="${label}-card-option"]`,
  renameInput: ".theme-rename-input",
  // The product reuses this data-cy for the Set as default button on the theme page.
  setDefaultButton: '[data-cy="create-new-group-button"]',
  editAction: ".themes-actions-item",
  colorInput: '[data-cy="color-picker-parent"] input',
};

const data = {};

const themesUrl = () => `/${Cypress.env("workspaceSlug") || "my-workspace"}/workspace-settings/themes`;

const listThemes = () =>
  cy
    .request({
      url: `${Cypress.env("server_host")}/api/themes`,
      headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
    })
    .its("body");

const themeByName = (name) =>
  listThemes().then((themes) => (Array.isArray(themes) ? themes : themes.themes || []).find((t) => t.name === name));

// Copies the definition of the built-in theme.
const createThemeByApi = (name) =>
  listThemes().then((themes) => {
    const list = Array.isArray(themes) ? themes : themes.themes || [];
    const basic = list.find((t) => t.isBasic || t.is_basic) || list[0];
    return cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/themes`,
      headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
      body: { name, organizationId: Cypress.env("workspaceId"), definition: basic.definition },
    });
  });

const openThemeMenu = (name) => {
  cy.get(themeSelectors.listItem(name)).trigger("mouseover");
  cy.get(themeSelectors.listItem(name)).find(themeSelectors.optionsButton).click({ force: true });
};

describe("Workspace settings - themes", () => {
  beforeEach(() => {
    data.themeName = `theme-${Date.now()}`;
    cy.apiLogin();
  });

  afterEach(() => {
    cy.apiLogin();
    listThemes().then((themes) => {
      const list = Array.isArray(themes) ? themes : themes.themes || [];
      const basic = list.find((t) => t.isBasic || t.is_basic);
      if (basic) {
        cy.request({
          method: "PATCH",
          url: `${Cypress.env("server_host")}/api/themes/${basic.id}/default`,
          headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
          body: { isDefault: true },
          failOnStatusCode: false,
        });
      }
      list
        .filter((t) => t.name.startsWith("theme-") || t.name.startsWith("renamed-"))
        .forEach((t) =>
          cy.request({
            method: "DELETE",
            url: `${Cypress.env("server_host")}/api/themes/${t.id}`,
            headers: { "Tj-Workspace-Id": Cypress.env("workspaceId") },
            failOnStatusCode: false,
          })
        );
    });
  });

  it("should create a custom theme [ATC-01]", () => {
    cy.intercept("POST", "**/api/themes").as("createTheme");
    cy.visit(themesUrl());

    cy.get(themeSelectors.createButton).click();
    cy.get(themeSelectors.nameInput).clear().type(data.themeName);
    cy.get(themeSelectors.saveButton).click();

    cy.wait("@createTheme").then(({ response }) => {
      expect(response.statusCode).to.eq(201);
      expect(response.body.name).to.eq(data.themeName);
    });
    cy.get(themeSelectors.listItem(data.themeName)).should("be.visible");
    themeByName(data.themeName).should("exist");
  });

  it("should rename a custom theme [ATC-02]", () => {
    const newName = `renamed-${Date.now()}`;
    createThemeByApi(data.themeName);
    cy.intercept("PATCH", "**/api/themes/*/name").as("renameTheme");
    cy.visit(themesUrl());

    openThemeMenu(data.themeName);
    cy.get(themeSelectors.cardOption("rename-theme")).click();
    cy.get(themeSelectors.renameInput).clear().type(newName);
    cy.contains("button", "Rename").click();

    cy.wait("@renameTheme").its("response.statusCode").should("eq", 200);
    cy.get(themeSelectors.listItem(newName)).should("be.visible");
    themeByName(newName).should("exist");
    themeByName(data.themeName).should("not.exist");
  });

  it("should set a custom theme as the workspace default [ATC-03]", () => {
    createThemeByApi(data.themeName);
    cy.intercept("PATCH", "**/api/themes/*/default").as("setDefault");
    cy.visit(themesUrl());

    cy.get(themeSelectors.listItem(data.themeName)).click();
    cy.get(themeSelectors.setDefaultButton).click();
    cy.contains("button", "Continue").click();

    cy.wait("@setDefault").its("response.statusCode").should("eq", 200);
    cy.get(themeSelectors.listItem(data.themeName)).should("contain.text", "Default");
    themeByName(data.themeName).then((theme) => expect(theme.isDefault ?? theme.is_default).to.eq(true));
  });

  it("should save a changed colour on a custom theme [ATC-04]", () => {
    const newColour = "#123456";
    createThemeByApi(data.themeName);
    cy.intercept("PATCH", "**/api/themes/*/definition").as("saveDefinition");
    cy.visit(themesUrl());

    cy.get(themeSelectors.listItem(data.themeName)).click();
    cy.get(themeSelectors.editAction).first().click();
    cy.get(themeSelectors.colorInput).first().clear().type(`${newColour}{enter}`);
    cy.get(themeSelectors.saveButton).click();

    cy.wait("@saveDefinition").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(JSON.stringify(request.body).toLowerCase()).to.include(newColour);
    });
    themeByName(data.themeName).then((theme) =>
      expect(JSON.stringify(theme.definition).toLowerCase()).to.include(newColour)
    );
  });

  it("should delete a custom theme [ATC-05]", () => {
    createThemeByApi(data.themeName);
    cy.intercept("DELETE", "**/api/themes/*").as("deleteTheme");
    cy.visit(themesUrl());

    openThemeMenu(data.themeName);
    cy.get(themeSelectors.cardOption("delete-theme")).click();
    cy.contains("button", "Delete").click();

    cy.wait("@deleteTheme").its("response.statusCode").should("eq", 200);
    cy.get(themeSelectors.listItem(data.themeName)).should("not.exist");
    themeByName(data.themeName).should("not.exist");
  });
});
