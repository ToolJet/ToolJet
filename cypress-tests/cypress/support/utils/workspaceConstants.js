import { commonSelectors, commonWidgetSelector } from "Selectors/common";
import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { importSelectors } from "Selectors/platform/exportImport";
import { workflowSelector } from "Selectors/platform/workflows";
import { importItemFromDevice } from "Support/utils/platform/itemsDashboard";
import { workspaceConstantsSelectors } from "Selectors/platform/workspaceConstants";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { appPromote } from "Support/utils/platform/multiEnv";
import { commonText } from "Texts/common";
import { workspaceConstantsText } from "Texts/platform/workspaceConstants";
import { commonEeSelectors, multiEnvSelector, versionModalSelector } from "Selectors/platform/eeCommon";


export const contantsNameValidation = (value, error) => {
  cy.get(workspaceConstantsSelectors.constantNameInput).click();
  cy.clearAndType(workspaceConstantsSelectors.constantNameInput, value);
  cy.get(workspaceConstantsSelectors.nameErrorText).verifyVisibleElement("have.text", error);
  cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.disabled");
};

// A closing dialog can leave the page unclickable (pointer-events: none stays on the body); a reload clears it, so reload and go back.
const waitForDialogClosed = (env, constantType) => {
  cy.get(commonSelectors.modalComponent).should("not.exist");
  cy.get("body").then(($body) => {
    if ($body.css("pointer-events") === "none") {
      cy.reload();
      if (env) selectEnv(env);
      if (constantType) switchToConstantTab(constantType);
    }
  });
  cy.get("body").should("not.have.css", "pointer-events", "none");
};

/**
 * @tjType   andVerifyConstants.add
 * @tjBlock  shared
 * @tjUsage  addAndVerifyConstants("rest_api_url_global", "http://130.131.160.149:4000")
 */
export const addAndVerifyConstants = (name, value, type = "global", env = "Development") => {
  const kind = /^secret/i.test(type) ? "Secret" : "Global";
  switchToConstantTab(type);
  cy.get(workspaceConstantsSelectors.addNewConstantButton).click();
  cy.clearAndType(workspaceConstantsSelectors.constantNameInput, name);
  cy.get(workspaceConstantsSelectors.constantTypeRadio(kind)).click();
  cy.get(workspaceConstantsSelectors.addEnvironmentValueButton(env)).click();
  cy.get(workspaceConstantsSelectors.constantValueInput(env)).type(value);
  cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.enabled").click();
  cy.get(workspaceConstantsSelectors.constantRow(name)).should("exist");
  waitForDialogClosed();
};

// The row actions only appear on hover; a plain click keeps the menu's focus handling intact, which a forced one does not.
/**
 * @tjType   constantRowMenu.open
 * @tjBlock  shared
 * @tjUsage  openConstantRowMenu(constantName)
 */
export const openConstantRowMenu = (name) => {
  cy.get(workspaceConstantsSelectors.constantTableRow(name)).realHover();
  cy.get(workspaceConstantsSelectors.constantRowMenuButton(name)).realClick();
};

export const deleteConstant = (name, constType = "Global") => {
  switchToConstantTab(constType);
  openConstantRowMenu(name);
  cy.get(workspaceConstantsSelectors.constDeleteButton(name)).realClick();
  cy.get(workspaceConstantsSelectors.deleteConstantButton).realClick();
  cy.get(workspaceConstantsSelectors.constantRow(name)).should("not.exist");
  waitForDialogClosed();
};

export const existingNameValidation = (
  constName,
  constValue,
  type = "Global"
) => {
  cy.clearAndType(commonSelectors.workspaceConstantNameInput, constName);
  cy.get(workspaceConstantsSelectors.constantsType(type)).check();
  cy.get(commonSelectors.workspaceConstantValueInput).click();
  cy.clearAndType(commonSelectors.workspaceConstantValueInput, constValue);
  cy.get(workspaceConstantsSelectors.addConstantButton).click();
  cy.get(commonSelectors.toastMessage)
    .as("toast")
    .should(
      "contain.text",
      workspaceConstantsText.constantsExisitToast("Global")
    );
};

export const verifyConstantFormUI = () => {
  cy.get(workspaceConstantsSelectors.addNewConstantButton).click();
  cy.get(workspaceConstantsSelectors.createConstantTitle).verifyVisibleElement(
    "contain.text",
    "Create constant"
  );
  [
    [workspaceConstantsSelectors.nameFieldLabel, "Name"],
    [workspaceConstantsSelectors.nameFieldHelperText, workspaceConstantsText.nameFieldHelperText],
    [workspaceConstantsSelectors.typeLabel, "Type"],
    [workspaceConstantsSelectors.globalConstLabel, "Global constants"],
    [workspaceConstantsSelectors.globalConstHelperText, workspaceConstantsText.globalConstHelperText],
    [workspaceConstantsSelectors.secretsConstLabel, "Secrets"],
    [workspaceConstantsSelectors.secretsConstHelperText, workspaceConstantsText.secretsConstHelperText],
    [workspaceConstantsSelectors.valueLabel, "Values"],
  ].forEach(([selector, text]) => {
    cy.get(selector).verifyVisibleElement("have.text", text);
  });
  // These two lines have no hook of their own.
  [workspaceConstantsText.valuesHelperText, "Name and type cannot be edited post-creation"].forEach((text) => {
    cy.get(commonSelectors.modalComponent).should("contain.text", text);
  });
  cy.get(workspaceConstantsSelectors.addEnvironmentButton).should("be.visible");
  cy.get(workspaceConstantsSelectors.saveConstantButton)
    .should("have.text", workspaceConstantsText.addConstantButton)
    .and("be.disabled");
  cy.get(commonSelectors.cancelButton).verifyVisibleElement("have.text", "Cancel");
  cy.get(commonSelectors.cancelButton).click();
  cy.get(commonSelectors.modalComponent).should("not.exist");
};

/**
 * @tjType   toConstantTab.switch
 * @tjBlock  shared
 * @tjUsage  switchToConstantTab("Secrets")
 */
export const switchToConstantTab = (constantType) => {
  cy.get(workspaceConstantsSelectors.constantTab(constantType)).click();
};

/**
 * @tjType   constantValueVisibility.verify
 * @tjBlock  shared
 * @tjUsage  verifyConstantValueVisibility(dataSourceSelector.baseUrlTextField, workspaceConstantsText.secretsHiddenText)
 */
export const verifyConstantValueVisibility = (constSelector, constValue) => {
  cy.get(constSelector).click();
  cy.get(dataSourceSelector.editorVariablePreview).should(
    "contain.text",
    constValue
  );
};

/**
 * @tjType   search.verify
 * @tjBlock  shared
 * @tjUsage  verifySearch({ envName: "Development" })
 */
export const verifySearch = (data) => {
  addAndVerifyConstants("secretconst", "secretvalue", "Secrets", data.envName);
  addAndVerifyConstants("globalconst", "globalvalue", "Global", data.envName);

  cy.get(commonSelectors.homePageIcon).click();
  cy.wait(500);
  cy.get(commonSelectors.workspaceConstantsIcon).click();
  selectEnv(data.envName);

  switchToConstantTab("Global");
  cy.clearAndType(workspaceConstantsSelectors.constantSearchInput, "globalconst");
  cy.get(workspaceConstantsSelectors.constantRow("globalconst")).should("exist");

  cy.clearAndType(workspaceConstantsSelectors.constantSearchInput, "secretconst");
  cy.get(workspaceConstantsSelectors.constantRow("globalconst")).should("not.exist");
  cy.get(workspaceConstantsSelectors.constantRow("secretconst")).should("not.exist");
  cy.get(workspaceConstantsSelectors.emptyStateHeader).verifyVisibleElement("have.text", workspaceConstantsText.noConstantsFoundHeader);
  cy.get(workspaceConstantsSelectors.emptyStateText).verifyVisibleElement("have.text", workspaceConstantsText.noResultsText("secretconst"));
  cy.get(workspaceConstantsSelectors.constantSearchInput).clear();
  deleteConstant("globalconst");

  cy.get(commonSelectors.homePageIcon).click();
  cy.wait(500);
  cy.get(commonSelectors.workspaceConstantsIcon).click();
  selectEnv(data.envName);
  switchToConstantTab("Secrets");
  cy.clearAndType(workspaceConstantsSelectors.constantSearchInput, "secretconst");
  cy.get(workspaceConstantsSelectors.constantRow("secretconst")).should("exist");

  cy.clearAndType(workspaceConstantsSelectors.constantSearchInput, "globalconst");
  cy.get(workspaceConstantsSelectors.constantRow("secretconst")).should("not.exist");
  cy.get(workspaceConstantsSelectors.constantSearchInput).clear();
  deleteConstant("secretconst", "Secrets");
};

export const VerifyConstantsFormInputValidation = () => {
  const invalidName = commonText.constantsNameError;
  const validationTests = [
    { value: " ", expectedError: invalidName },
    { value: "9", expectedError: invalidName },
    { value: "%", expectedError: invalidName },
    { value: "Test spacing", expectedError: invalidName },
    {
      value: "Xk4jY2mLn8pQsZ9Rt6vBc7wJaHqOdEfGuVxY3NkMLzPoWX5weetr",
      expectedError: "Name must be 50 characters or fewer",
    },
  ];

  cy.get(workspaceConstantsSelectors.addNewConstantButton).click();
  validationTests.forEach(({ value, expectedError }) => {
    contantsNameValidation(value, expectedError);
  });

  cy.clearAndType(
    workspaceConstantsSelectors.constantNameInput,
    "Xk4jY2mLn8pQsZ9Rt6vBc7wJaHqOdEfGuVxY3NkMLzPoWX5wee"
  );
  cy.get(workspaceConstantsSelectors.nameErrorText).should("not.exist");
  cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.disabled");

  // A value box left empty is flagged once it loses focus.
  cy.get(workspaceConstantsSelectors.addEnvironmentValueButton("Production")).click();
  cy.get(workspaceConstantsSelectors.constantValueInput("Production")).focus().blur();
  cy.get(workspaceConstantsSelectors.constantValueError("Production")).verifyVisibleElement(
    "have.text",
    workspaceConstantsText.valueRequiredError
  );
  cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.disabled");
  cy.get(commonSelectors.cancelButton).click();
  cy.get(commonSelectors.modalComponent).should("not.exist");
};

/**
 * @tjBlock  shared
 */
export const constantsCRUDAndValidations = (data) => {
  const isSecret = data.constantType === "Secrets";
  const kind = isSecret ? "Secret" : "Global";

  cy.get(commonSelectors.homePageIcon).click();
  cy.wait(500);
  cy.get(commonSelectors.workspaceConstantsIcon).click();
  selectEnv(data.envName);
  switchToConstantTab(data.constantType);

  cy.get(workspaceConstantsSelectors.addNewConstantButton).click();
  cy.clearAndType(workspaceConstantsSelectors.constantNameInput, data.constName);
  cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.disabled");
  cy.get(workspaceConstantsSelectors.constantTypeRadio(kind)).click();
  cy.get(workspaceConstantsSelectors.addEnvironmentValueButton(data.envName)).click();
  cy.get(workspaceConstantsSelectors.constantValueInput(data.envName)).type("text");
  cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.enabled");
  cy.get(commonSelectors.cancelButton).click();
  cy.get(commonSelectors.modalComponent).should("not.exist");

  addAndVerifyConstants(data.constName, data.constName, data.constantType, data.envName);
  cy.verifyToastMessage(
    commonSelectors.toastMessage,
    isSecret
      ? workspaceConstantsText.secretConstantCreatedToast
      : workspaceConstantsText.constantCreatedToast("Global"),
    false
  );

  cy.get(workspaceConstantsSelectors.constantEditButton(data.constName)).click();
  cy.get(workspaceConstantsSelectors.editConstantTitle).should("contain.text", "Edit constant");
  cy.get(workspaceConstantsSelectors.constantNameInput).should("be.disabled");
  ["Global", "Secret"].forEach((type) => {
    cy.get(workspaceConstantsSelectors.constantTypeRadio(type)).should("be.disabled");
  });

  if (isSecret) {
    // The server never returns a secret value, so the field starts empty and the value stays masked
    cy.get(workspaceConstantsSelectors.constantValueInput(data.envName)).should("have.value", "");
    cy.get(workspaceConstantsSelectors.constantValueInput(data.envName)).type(data.newConstvalue);
    cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.enabled").click();
    cy.verifyToastMessage(commonSelectors.toastMessage, workspaceConstantsText.constantUpdatedToast);
    waitForDialogClosed(data.envName, data.constantType);
    cy.get(workspaceConstantsSelectors.constantValue(data.constName)).verifyVisibleElement(
      "have.text",
      workspaceConstantsText.secretMask
    );
    cy.get(workspaceConstantsSelectors.constantRevealButton(data.constName)).should("not.exist");
  } else {
    cy.get(workspaceConstantsSelectors.constantValueInput(data.envName)).should("have.value", data.constName);
    cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.disabled");
    cy.clearAndType(workspaceConstantsSelectors.constantValueInput(data.envName), data.newConstvalue);
    cy.get(workspaceConstantsSelectors.saveConstantButton).should("be.enabled").click();
    cy.verifyToastMessage(commonSelectors.toastMessage, workspaceConstantsText.constantUpdatedToast);
    waitForDialogClosed(data.envName, data.constantType);
    cy.get(workspaceConstantsSelectors.constantRevealButton(data.constName)).click();
    cy.get(workspaceConstantsSelectors.constantValue(data.constName)).verifyVisibleElement(
      "have.text",
      data.newConstvalue
    );
  }

  openConstantRowMenu(data.constName);
  cy.get(workspaceConstantsSelectors.constDeleteButton(data.constName)).realClick();
  cy.get(commonSelectors.modalMessage).verifyVisibleElement(
    "have.text",
    workspaceConstantsText.deleteConstantText(data.constName)
  );
  cy.get(commonSelectors.cancelButton).realClick();
  waitForDialogClosed(data.envName, data.constantType);
  cy.get(workspaceConstantsSelectors.constantRow(data.constName)).should("exist");
  openConstantRowMenu(data.constName);
  cy.get(workspaceConstantsSelectors.constDeleteButton(data.constName)).realClick();
  cy.get(workspaceConstantsSelectors.deleteConstantButton).realClick();
  cy.verifyToastMessage(commonSelectors.toastMessage, workspaceConstantsText.constantDeletedToast);
  cy.get(workspaceConstantsSelectors.constantRow(data.constName)).should("not.exist");
  waitForDialogClosed(data.envName, data.constantType);
};

export const VerifyEmptyScreenUI = (envName) => {
  cy.get(workspaceConstantsSelectors.emptyStateImage).should("be.visible");
  cy.get(workspaceConstantsSelectors.emptyStateHeader).verifyVisibleElement(
    "have.text",
    workspaceConstantsText.emptyStateHeader
  );
  cy.get(workspaceConstantsSelectors.emptyStateText).should(
    "have.text",
    workspaceConstantsText.emptyStateText
  );
  cy.get(workspaceConstantsSelectors.tableAddNewConstButton).should(
    "be.visible"
  );

  cy.get(workspaceConstantsSelectors.envName).should(
    "have.text",
    `${envName} (8)`
  );
};

export const selectEnv = (envName) => {
  cy.get(workspaceConstantsSelectors.environmentSelect).click({ force: true });
  cy.get(workspaceConstantsSelectors.environmentOption(envName)).click({ force: true });
  cy.get(workspaceConstantsSelectors.environmentSelect).should("contain.text", envName);
};

/**
 * @tjType   andUpdateConstant.create
 * @tjBlock  shared
 * @tjUsage  createAndUpdateConstant("gconst", "149", ["Global"], ["development", "staging", "production"])
 */
export const createAndUpdateConstant = (
  name,
  value,
  types,
  envs,
  updates = {}
) =>
  cy.apiCreateWorkspaceConstant(name, value, types, envs).then((res) => {
    const id = res.body.constant.id;
    Object.entries(updates).forEach(([updateEnv, updateValue]) => {
      cy.apiUpdateWsConstant(id, updateValue, updateEnv);
    });
  });

/**
 * @tjType   inputValues.verify
 * @tjBlock  shared
 * @tjUsage  verifyInputValues(3, 6, "Production environment testing")
 */
export const verifyInputValues = (
  start,
  end,
  expectedValue,
  timeout = 10000
) => {
  for (let i = start; i <= end; i++) {
    cy.wait(750);
    cy.get(
      `[data-cy="textinput${i}-input"]`
    ).verifyVisibleElement("have.value", expectedValue, { timeout });
  }
};

/**
 * @tjType   constantsApp.import
 * @tjBlock  shared
 * @tjUsage  importConstantsApp("cypress/fixtures/templates/workspace_constants.json")
 */
export const importConstantsApp = (filePath, app = true) => {
  importItemFromDevice(filePath);
  if (app) {
    cy.intercept({ method: "GET", pathname: /^\/api\/apps\/[0-9a-f-]{36}$/ }).as("getAppData");
    cy.get(importSelectors.importAppButton).click();
    cy.get('[data-cy="draggable-widget-textinput1"]').should("be.visible");
    cy.wait("@getAppData").then((interception) => {
      const responseData = interception.response.body;

      Cypress.env("editingVersionId", responseData.editing_version.id);
      Cypress.env("appId", responseData.id);
    });
    cy.apiPublishDraftVersion("v1");

    cy.wait(3000);
  } else {
    cy.get(workflowSelector.importWorkFlowsButton).click();
    cy.get(workflowSelector.startNode, { timeout: 30000 }).should("be.visible");
  }
};

/**
 * @tjType   secretConstantNotResolved.verify
 * @tjBlock  shared
 * @tjUsage  verifySecretConstantNotResolved("textinput2")
 */
export const verifySecretConstantNotResolved = (inputWidget) => {
  cy.openComponentSidebar();
  cy.get(`[data-cy="${inputWidget}-input"]`)
    .verifyVisibleElement("have.value", "")
    .click();
};

/**
 * @tjType   globalConst.verify
 * @tjBlock  shared
 */
export const verifyGlobalConstInStaticQuery = (selector, expected) => {
  openQueriesPanel();
  cy.get(selector).click();
  cy.get(".rest-api-methods-select-element-container .codehinter-container")
    .eq(0)
    .click();
  cy.wait(500);
  cy.get(".text-secondary").should("have.text", expected);
};

/**
 * @tjType   staticQueryPreview.verify
 * @tjBlock  shared
 * @tjUsage  verifyStaticQueryPreview('[data-cy="list-query-constants_runjs"]', "customHeader")
 */
export const verifyStaticQueryPreview = (selector, expected) => {
  openQueriesPanel();
  cy.get(selector).click();
  cy.get(dataSourceSelector.queryPreviewButton).click();
  cy.get(dataSourceSelector.previewJsonDataContainer).should(
    "contain.text",
    expected
  );
};

/**
 * @tjType   secret.verify
 * @tjBlock  shared
 * @tjUsage  verifySecretInStaticQueryRaw('[data-cy="list-query-secret_runjs"]')
 */
export const verifySecretInStaticQueryRaw = (selector) => {
  cy.get(selector).click();
  cy.get(dataSourceSelector.queryPreviewButton).click();
  cy.get(dataSourceSelector.previewTabRaw).click();
  cy.get(dataSourceSelector.previewTabRawContainer).contains(
    "secrets is not defined"
  );
};

/**
 * @tjBlock  shared
 * @tjUsage  previewAppAndVerify(3, 6, "Development environment testing")
 */
export const previewAppAndVerify = (start, end, expectedValue) => {
  cy.openInCurrentTab(commonWidgetSelector.previewButton);
  cy.wait(3000);
  cy.get(commonWidgetSelector.draggableWidget("textinput1")).should(
    "be.visible"
  );
  for (let i = end; i >= start; i--) {
    cy.wait(750);
    cy.get(
      `[data-cy="textinput${i}-input"]`
    ).verifyVisibleElement("have.value", expectedValue, { timeout: 10000 });
  }
  cy.go("back");
  cy.wait(2000);
};

/**
 * @tjType   envAndVerify.promote
 * @tjBlock  shared
 * @tjUsage  promoteEnvAndVerify("development", "staging", 3, 16, "Staging environment testing")
 */
export const promoteEnvAndVerify = (
  fromEnv,
  toEnv,
  start,
  end,
  expectedValue
) => {
  appPromote(fromEnv, toEnv);
  cy.waitForElement(versionModalSelector.versionLockInfoText)
  cy.wait(2000);
  cy.get(
    `[data-cy="textinput1-input"]`
  ).verifyVisibleElement("have.value", "customHeader");
  verifyInputValues(start, end, expectedValue);
  verifySecretConstantNotResolved("textinput2");
  previewAppAndVerify(start, end, expectedValue);
};

/**
 * @tjBlock  shared
 */
export const assertTooltipText = (selector, expected) => {
  cy.get(selector).parent().realHover();
  cy.get('[role="tooltip"], .tooltip-inner')
    .last()
    .should(($el) => {
      const plainText = $el.text().replace(/\s+/g, " ").trim();
      expect(plainText).to.eq(expected);
    });
};
