import { Environments, WidgetPositions } from "Constants/constants/multiEnv";
import { commonSelectors, commonWidgetSelector } from "Selectors/common";
import { commonEeSelectors, multiEnvSelector, versionModalSelector } from "Selectors/platform/eeCommon";
import { appVersionSelectors } from "Selectors/platform/exportImport";
import { appEditorSelector } from "Selectors/platform/multiEnv";
import { openInspector, openSubNode } from "Support/utils/appBuilder/inspectorTree";
import { closeQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { appVersionText } from "Texts/platform/exportImport";

export const promoteApp = () => {
  cy.get(commonEeSelectors.promoteButton).click();
  cy.get(commonEeSelectors.promoteButton).eq(1).click();
  cy.waitForAppLoad();
  cy.wait(3000);
};

/**
 * @tjType   app.release
 * @tjBlock  access
 * @tjUsage  releaseApp()
 */
export const releaseApp = () => {
  cy.get(multiEnvSelector.environmentsTag("production")).click();

  cy.get(commonSelectors.releaseButton).click();
  cy.get(commonSelectors.yesButton).click();
  cy.verifyToastMessage(commonSelectors.toastMessage, "Version v1 released");
  cy.wait(500);
};

export const launchApp = () => {
  cy.url().then((url) => {
    const parts = url.split("/");
    const value = parts[parts.length - 1];
    cy.visit(`/applications/${value}`);
    cy.wait(3000);
  });
};

/**
 * @tjType   version.create
 * @tjBlock  shared
 * @tjUsage  createVersionFromDraft("v1")
 */
export const createVersionFromDraft = (version) => {
  cy.get(multiEnvSelector.environmentsTag("development")).click();
  cy.get(versionModalSelector.saveVersionButton(version)).click();
  cy.get(versionModalSelector.createVersionModal.saveButton).click();
  cy.get(versionModalSelector.versionLockInfoText, { timeout: 10000 }).verifyVisibleElement(
    "have.text",
    "This version is locked. To make edits, create a draft version."
  );

};
/**
 * @tjType   env.promote
 * @tjBlock  access
 * @tjUsage  promoteEnv("staging")
 */
export const promoteEnv = (fromEnv) => {
  cy.get(multiEnvSelector.environmentsTag(fromEnv)).click();
  cy.waitForElement(commonEeSelectors.promoteVersionButton);
  cy.get(commonEeSelectors.promoteVersionButton, { timeout: 10000 }).click();
  cy.get(commonEeSelectors.promoteButton, { timeout: 10000 }).click();
  cy.reload();
};

// The version menu stays open after a promote; while open, its env toggle duplicates the header pill's env data-cy.
export const closeVersionMenu = () => {
  cy.get("body").then(($body) => {
    if ($body.find(multiEnvSelector.versionMenuEnvToggle).length) cy.get("body").type("{esc}");
  });
  cy.get(multiEnvSelector.versionMenuEnvToggle).should("not.exist");
};

/**
 * @tjBlock  shared
 * @tjUsage  appPromote(Environments.development, Environments.staging)
 */
export const appPromote = (fromEnv, toEnv) => {
  const commonActions = () => {
    cy.get(multiEnvSelector.environmentsTag(fromEnv)).click();

    cy.waitForElement(commonEeSelectors.promoteVersionButton);
    cy.wait(200);
    cy.get(commonEeSelectors.promoteVersionButton, { timeout: 10000 }).click();
    // Wait on the promote request itself — common to BOTH app and module
    // promotes (PUT /api/v2/apps/{id}/versions/{vid}/promote). The previous
    // cy.waitForAppLoad() keyed off /api/data-queries, which the module editor
    // never fires on promote, so module promote flows timed out.
    cy.intercept("PUT", "**/versions/**/promote").as("promoteApi");
    cy.get(commonEeSelectors.promoteButton, { timeout: 10000 }).click();
    cy.wait("@promoteApi", { timeout: 15000 });
    cy.wait(2000);
    closeVersionMenu();
  };

  const transitions = {
    [Environments.development]: {
      [Environments.staging]: commonActions,
      [Environments.production]: () => {
        commonActions();
        appPromote("staging", "production");
      },
      release: () => {
        commonActions();
        commonActions();
        cy.get(commonSelectors.releaseButton).click();
        cy.get(commonSelectors.yesButton).click();
        cy.wait(500);
      },
    },
    staging: {
      production: commonActions,
      release: () => {
        commonActions();
        cy.get(commonSelectors.releaseButton).click();
        cy.get(commonSelectors.yesButton).click();
        cy.wait(500);
      },
    },
  };

  const transition = transitions[fromEnv]?.[toEnv];
  transition();
};

export const createNewVersion = (value, newVersion = [], version) => {
  cy.get('[data-cy="list-current-env-name"]').click();
  cy.get(appEditorSelector.editor.pages.envNameList).eq(0).click();
  cy.get(appVersionSelectors.currentVersionField(value)).click();
  cy.get(appVersionSelectors.createNewVersionButton).click();
  cy.get(appVersionSelectors.createVersionInputField).click();
  cy.contains(`[id*="react-select-"]`, version).click();
  cy.get(appVersionSelectors.versionNameInputField).click().type(newVersion[0]);
  cy.get(appVersionSelectors.createNewVersionButton).click();
  cy.waitForAppLoad();
  cy.verifyToastMessage(
    commonSelectors.toastMessage,
    appVersionText.createdToastMessage
  );
  cy.get(appVersionSelectors.currentVersionField(newVersion[0])).should(
    "be.visible"
  );
};

export const selectVersion = (value, newVersion = []) => {
  cy.get(appVersionSelectors.currentVersionField(value)).click();
  cy.get(".react-select__menu-list .app-version-name")
    .contains(newVersion[0])
    .click();
  cy.waitForAppLoad();
};

export const selectEnv = (envName) => {
  const envIndex = {
    development: 0,
    staging: 1,
    production: 2,
  }[envName];

  const isValidEnvName = (envName) =>
    envName === "development" ||
    envName === "staging" ||
    envName === "production";

  if (isValidEnvName(envName)) {
    cy.wait(1000);
    cy.waitForElement('[data-cy="list-current-env-name"]');
    cy.get('[data-cy="list-current-env-name"]').click();
    cy.wait(500);
    const envSelector = `${appEditorSelector.editor.pages.envNameList}:eq(${envIndex})`;
    cy.get(envSelector).click();
    cy.waitForAppLoad();
  }
};

/**
 * @tjBlock  workspace
 * @tjUsage  setupPostgreSQLDataSource(names.dsName, names.secretConstantName, names.dbNameConstant)
 */
export const setupPostgreSQLDataSource = (
  dsName,
  secretConstantName,
  dbNameConstant
) => {
  cy.apiCreateDataSource(
    `${Cypress.env("server_host")}/api/data-sources`,
    dsName,
    "postgresql",
    [
      { key: "connection_type", value: "manual", encrypted: false },
      {
        key: "host",
        value: `{{secrets.${secretConstantName}}}`,
        encrypted: false,
      },
      { key: "port", value: 5432, encrypted: false },
      { key: "ssl_enabled", value: false, encrypted: false },
      {
        key: "database",
        value: `{{constants.${dbNameConstant}}}`,
        encrypted: false,
      },
      { key: "ssl_certificate", value: "none", encrypted: false },
      { key: "username", value: Cypress.env("pg_user"), encrypted: false },
      { key: "password", value: Cypress.env("pg_password"), encrypted: false },
      { key: "ca_cert", value: null, encrypted: true },
      { key: "client_key", value: null, encrypted: true },
      { key: "client_cert", value: null, encrypted: true },
      { key: "root_cert", value: null, encrypted: true },
      { key: "connection_string", value: null, encrypted: true },
    ]
  );
};

/**
 * @tjType   appWithComponents.create
 * @tjBlock  workspace
 */
export const createAppWithComponents = (
  appName,
  dsName,
  dbNameConstant,
  tableNameConstant,
  globalConstantName
) => {
  return cy.apiCreateApp(appName).then(() => {
    cy.apiAddQueryToApp({
      queryName: "psql",
      options: {
        mode: "sql",
        transformationLanguage: "javascript",
        enableTransformation: false,
        query: `SELECT * FROM {{constants.${tableNameConstant}}} WHERE constant = '{{constants.${globalConstantName}}}';`,
        runOnPageLoad: true,
      },
      dataSourceName: dsName,
      dsKind: "postgresql",
    });
    cy.apiAddComponentToApp(
      appName,
      "constant_data",
      WidgetPositions.constantData,
      "Text",
      `{{constants.${dbNameConstant}}}`
    );

    cy.apiAddComponentToApp(
      appName,
      "query_data",
      WidgetPositions.queryData,
      "Text",
      `{{JSON.stringify(queries.psql.data)}}`
    );
  });
};

// The editor canvas is position: fixed, so Cypress counts a Text component under the open
// query editor as hidden. Close the editor and the Queries list first; neither is open in preview.
/**
 * @tjType   environmentData.verify
 * @tjBlock  workspace
 * @tjUsage  verifyEnvironmentData(DBValues.production, EnvironmentValues.production)
 */
export const verifyEnvironmentData = (expectedDbValue, expectedQueryValue) => {
  cy.get("body").then(($body) => {
    if ($body.find('[data-cy="query-configuration-close-button"]').length) {
      cy.get('[data-cy="query-configuration-close-button"]').click();
    }
  });
  closeQueriesPanel();
  cy.get(commonWidgetSelector.draggableWidget("constant_data"))
    .should("be.visible")
    .should("contain.text", expectedDbValue);
  cy.get(commonWidgetSelector.draggableWidget("query_data")).should(
    "contain.text",
    expectedQueryValue
  );
};

/**
 * @tjType   environment.select
 * @tjBlock  workspace
 * @tjUsage  selectEnvironment("Staging")
 */
export const selectEnvironment = (envName) => {
  cy.get(multiEnvSelector.previewSettings).click({ timeout: 10000 });
  cy.forceClickOnCanvas();
  cy.wait(1000);
  cy.get(multiEnvSelector.previewSettings).click({ timeout: 10000 });

  cy.get(multiEnvSelector.envContainer).click({ timeout: 10000 });
  cy.get(multiEnvSelector.envNameList)
    .contains(envName)
    .click({ timeout: 10000 });
};

/**
 * @tjType   andVisitApp.release
 * @tjBlock  workspace
 * @tjUsage  releaseAndVisitApp(testData.appSlug)
 */
export const releaseAndVisitApp = (appSlug) => {
  cy.get(multiEnvSelector.environmentsTag("production")).click();
  cy.get(commonSelectors.releaseButton).click();
  cy.get(commonSelectors.yesButton).click();
  cy.verifyToastMessage(commonSelectors.toastMessage, "Version v1 released");

  cy.get(commonWidgetSelector.shareAppButton).click();
  cy.get(commonWidgetSelector.makePublicAppToggle).check();
  cy.clearAndType(commonWidgetSelector.appNameSlugInput, appSlug);

  cy.get(commonSelectors.appSlugAccept)
    .should("be.visible")
    .and("have.text", "Slug accepted!");
  cy.apiLogout();

  cy.visitSlug({
    actualUrl: `${Cypress.config("baseUrl")}/applications/${appSlug}`,
  });
};

/**
 * @tjType   queryEditorDisabled.verify
 * @tjBlock  workspace
 * @tjUsage  verifyQueryEditorDisabled()
 */
export const verifyQueryEditorDisabled = () => {
  cy.get(appEditorSelector.editor.queryDetailsContainer).should(
    "have.class",
    "disabled"
  );
};

/**
 * @tjType   globalSettingsDisabled.verify
 * @tjBlock  workspace
 * @tjUsage  verifyGlobalSettingsDisabled()
 */
export const verifyGlobalSettingsDisabled = () => {
  cy.get(versionModalSelector.versionLockInfoText, { timeout: 10000 }).verifyVisibleElement(
    "have.text",
    "This version is locked. To make edits, create a draft version."
  );
  cy.get(appEditorSelector.settings.settingsSidebarIcon).click({ force: true });
  cy.get(appEditorSelector.settings.maintenanceToggle).should("be.enabled");
  cy.get(appEditorSelector.settings.maxCanvasWidthInput)
    .parents(".disabled")
    .should("exist");
  cy.get(appEditorSelector.settings.appSlugInput).should("not.be.disabled");
};

// A locked version's runtime Inspector shows a component's details without the Delete Component action.
/**
 * @tjType   inspectorMenuHasNoDeleteOption.verify
 * @tjBlock  workspace
 * @tjUsage  verifyInspectorMenuHasNoDeleteOption()
 */
export const verifyInspectorMenuHasNoDeleteOption = (componentName = "constant_data") => {
  openInspector();
  cy.get(appEditorSelector.editor.inspector.componentsExpandButton).should("be.visible");
  openSubNode(componentName, "components");
  cy.get(appEditorSelector.editor.inspector.detailPath)
    .should("be.visible")
    .and("contain.text", componentName);
  cy.get(appEditorSelector.editor.inspector.deleteComponentAction).should("not.exist");
  cy.get(appEditorSelector.editor.inspector.anyDeleteInDetailActions).should("not.exist");
  cy.forceClickOnCanvas();
};

/**
 * @tjType   componentsManagerDisabled.verify
 * @tjBlock  workspace
 * @tjUsage  verifyComponentsManagerDisabled()
 */
export const verifyComponentsManagerDisabled = () => {
  //cy.get(".widgets-list").should("have.css", "pointer-events", "none");
  cy.get(appEditorSelector.editor.components.componentsPlusButton).click();
};

/**
 * @tjType   pageSettingsDisabled.verify
 * @tjBlock  workspace
 * @tjUsage  verifyPageSettingsDisabled()
 */
export const verifyPageSettingsDisabled = () => {
  cy.get(appEditorSelector.editor.pages.pagesTabButton).click();
  cy.get(versionModalSelector.versionLockInfoText).verifyVisibleElement(
    "have.text",
    "This version is locked. To make edits, create a draft version."
  );
  cy.get(".pages-settings .disabled", {
    timeout: 8000,
  }).should("exist");
  cy.forceClickOnCanvas();
};

export const verifyComponentInspectorDisabled = () => {
  cy.get(commonWidgetSelector.draggableWidget("button1")).click();
  cy.wait(500);
  cy.get(versionModalSelector.versionLockInfoText).verifyVisibleElement(
    "have.text",
    "This version is locked. To make edits, create a draft version."
  );
  cy.get("#inspector-tabpane-properties .disabled").should("exist");
  cy.get("#inspector-tabpane-styles .disabled").should("exist");
  cy.forceClickOnCanvas();
};

/**
 * @tjBlock  workspace
 * @tjUsage  setupWorkspaceConstant(names.dbNameConstant, DBValues, "Global")
 */
export const setupWorkspaceConstant = (
  constantName,
  values,
  tag = "Global"
) => {
  const getValue = (env) => values[env] || values;
  cy.apiCreateWorkspaceConstant(
    constantName,
    getValue(Environments.development),
    [tag],
    [Environments.development]
  ).then((res) => {
    const constantId = res.body.constant.id;
    cy.apiUpdateWsConstant(
      constantId,
      getValue(Environments.staging),
      Environments.staging
    );
    cy.apiUpdateWsConstant(
      constantId,
      getValue(Environments.production),
      Environments.production
    );
  });
};
