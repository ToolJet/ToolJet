import { commonSelectors, commonWidgetSelector } from "Selectors/common";

const stylesEditor = '[data-cy="custom-styles-input-field"]';
const saveButton = '[data-cy="save-button"]';
const widgetName = "styledtext";
const styles = `[data-cy="draggable-widget-${widgetName}"] { outline: 3px solid rgb(255, 0, 0) !important; }`;
const data = {};

const saveStylesFromSettings = (value) => {
  cy.intercept("POST", "**/api/custom-styles").as("saveStyles");
  cy.visit(`/${Cypress.env("workspaceSlug")}/workspace-settings/custom-styles`);
  if (value) {
    cy.get(stylesEditor).clearAndTypeOnCodeMirror(value);
  } else {
    cy.get(stylesEditor).clearCodeMirror();
  }
  cy.get(saveButton).click();
  cy.get(commonSelectors.toastMessage).should("contain.text", "Custom styles updated successfully");
};

const widgetOutlineColor = () =>
  cy.get(commonWidgetSelector.draggableWidget(widgetName)).should("be.visible").then(($el) =>
    window.getComputedStyle($el[0]).outlineColor
  );

describe("Workspace settings - custom styles", () => {
  beforeEach(() => {
    data.appName = `styles-app-${Date.now()}`;
    cy.apiLogin();
    cy.apiCreateApp(data.appName);
    cy.apiAddComponentToApp(data.appName, widgetName, {}, "Text", "Styled text");
    cy.apiReleaseApp(data.appName);
    cy.getAppId(data.appName).then((appId) => {
      data.appId = appId;
    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/custom-styles`,
      body: { styles: "" },
      failOnStatusCode: false,
    });
    cy.apiDeleteApp(`${data.appId}`);
  });

  it("should apply saved custom styles in the released app [ATC-01]", () => {
    saveStylesFromSettings(styles);
    cy.wait("@saveStyles").then(({ request, response }) => {
      expect(response.statusCode).to.be.oneOf([200, 201]);
      expect(request.body.styles).to.include("rgb(255, 0, 0)");
    });

    cy.intercept("GET", "**/api/custom-styles/app").as("appStyles");
    cy.then(() => cy.visit(`/applications/${data.appId}`));
    cy.wait("@appStyles").its("response.body.css").should("include", "rgb(255, 0, 0)");
    widgetOutlineColor().should("eq", "rgb(255, 0, 0)");
  });

  it("should restore the default look once the custom styles are removed [ATC-02]", () => {
    saveStylesFromSettings(styles);
    cy.wait("@saveStyles");
    saveStylesFromSettings("");
    cy.wait("@saveStyles").then(({ request, response }) => {
      expect(response.statusCode).to.be.oneOf([200, 201]);
      expect(request.body.styles).to.eq("");
    });

    cy.then(() => cy.visit(`/applications/${data.appId}`));
    widgetOutlineColor().should("not.eq", "rgb(255, 0, 0)");
  });
});
