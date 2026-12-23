import { commonSelectors } from "Selectors/common";
import { moduleSelectors } from "Selectors/platform/modules";
import { deleteDownloadsFolder } from "Support/utils/common";
import { createModuleViaAPI, openModulesList } from "Support/utils/platform/modules";
import { chooseRowAction } from "Support/utils/platform/itemsDashboard";


describe("Module Export", () => {
  const testId = Date.now();
  const wsName = `modules-export-${testId}`;
  const wsSlug = wsName;
  const moduleName = `QA Module ${testId}`;

  let workspaceId;

  before(() => {
    cy.apiLogin();
    cy.apiCreateWorkspace(wsName, wsSlug).then((res) => {
      workspaceId = res.body.organization_id;
      Cypress.env("workspaceId", workspaceId);
      Cypress.env("workspaceSlug", wsSlug);
    });
  });

  after(() => {
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(workspaceId));
  });

  beforeEach(() => {
    deleteDownloadsFolder();
    cy.exec("mkdir -p ./cypress/downloads/");

    cy.apiLogin();
  });

  it("should export a module and verify the downloaded file", () => {
    cy.apiDeleteAllModules();
    createModuleViaAPI(moduleName);

    openModulesList();

    chooseRowAction(moduleName, "Export module");

    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      "Module has been exported successfully!"
    );

    // The exported filename replaces spaces in the module name with hyphens:

    const hyphenatedModuleName = moduleName.replace(/\s+/g, "-");

    cy.exec("ls ./cypress/downloads/").then((result) => {
      const downloadedModuleExportFileName = result.stdout.split("\n")[0];
      const filePath = `./cypress/downloads/${downloadedModuleExportFileName}`;

      expect(downloadedModuleExportFileName).to.contain(hyphenatedModuleName);

      cy.readFile(filePath).then((moduleData) => {
        expect(moduleData.app[0].definition.appV2.type).to.equal("module");
        expect(moduleData.app[0].definition.appV2.name).to.equal(moduleName);
      });
    });
  });
});
