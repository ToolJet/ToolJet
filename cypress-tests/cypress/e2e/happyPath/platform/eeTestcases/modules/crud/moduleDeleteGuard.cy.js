import { commonSelectors, commonWidgetSelector } from "Selectors/common";
import {
  attemptDeleteModuleFromList,
  authorModuleContract,
  createModuleViaAPI,
  dragModuleIntoCanvas,
  openModulesList,
  publishModuleVersion,
} from "Support/utils/platform/modules";

const moduleViewer = "moduleviewer1";
const data = {};

describe("Modules - delete guard while an app uses the module", () => {
  beforeEach(() => {
    const stamp = Date.now();
    const short = String(stamp).slice(-6);
    data.workspaceName = `module-guard-${stamp}`;
    data.moduleName = `Guard Mod ${short}`;
    data.appName = `Guard App ${short}`;

    cy.apiLogin();
    cy.apiCreateWorkspace(data.workspaceName, data.workspaceName).then((res) => {
      data.workspaceId = res.body.organization_id;
      Cypress.env("workspaceId", data.workspaceId);
      Cypress.env("workspaceSlug", data.workspaceName);
    });
    cy.then(() => cy.apiLogin("dev@tooljet.io", "password", data.workspaceId));
    cy.then(() => {
      createModuleViaAPI(data.moduleName);
      authorModuleContract();
      publishModuleVersion("v1", "v1-published");
    });
    cy.apiCreateApp(data.appName).then(() => {
      data.appId = Cypress.env("appId");
    });
    cy.viewport(2000, 1900);
    cy.then(() => {
      cy.openApp();
      dragModuleIntoCanvas(data.moduleName);
      cy.get(commonWidgetSelector.draggableWidget(moduleViewer)).should("exist");
    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(data.workspaceId));
  });

  it("should refuse to delete a module that an app on the same branch uses [ATC-01]", () => {
    cy.intercept("DELETE", "**/api/apps/*").as("deleteModule");
    openModulesList();
    attemptDeleteModuleFromList(data.moduleName);

    cy.wait("@deleteModule").then(({ response }) => {
      expect(response.statusCode).to.be.within(400, 499);
    });
    cy.get(commonSelectors.toastMessage).should("be.visible");
    cy.get(commonSelectors.appCard(data.moduleName)).should("be.visible");

    cy.then(() => cy.apiDeleteApp(data.appId));
    openModulesList();
    attemptDeleteModuleFromList(data.moduleName);
    cy.wait("@deleteModule").its("response.statusCode").should("eq", 200);
    cy.get(commonSelectors.appCard(data.moduleName)).should("not.exist");
  });
});
