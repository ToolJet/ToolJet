import moment from "moment";
import {
  commonSelectors,
  commonWidgetSelector,
  cyParamName,
} from "Selectors/common";
import { commonEeSelectors, multiEnvSelector } from "Selectors/platform/eeCommon";
import { profileSelector } from "Selectors/platform/profile";
import { appPromote } from "Support/utils/platform/multiEnv";
import { commonText, path } from "Texts/common";

export const navigateToProfile = () => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonSelectors.profileSettings).click();
  cy.url().should("include", "settings");
};

/**
 * @tjBlock  shared
 * @tjUsage  logout()
 */
export const logout = () => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonSelectors.logoutLink).click();
  cy.wait(1000);
};

/**
 * @tjType   toManageUsers.navigate
 * @tjBlock  shared
 * @tjUsage  navigateToManageUsers()
 */
export const navigateToManageUsers = () => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonSelectors.workspaceSettings).click();
  cy.get(commonSelectors.manageUsersOption).click({ force: true });
};

/**
 * @tjType   toManageGroups.navigate
 * @tjBlock  shared
 * @tjUsage  navigateToManageGroups()
 */
export const navigateToManageGroups = () => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonSelectors.workspaceSettings).click();
  cy.get(commonSelectors.manageGroupsOption).click();
};

export const navigateToWorkspaceVariable = () => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonSelectors.workspaceSettings).click();
  cy.get(commonSelectors.workspaceVariableOption).click();
};

/**
 * @tjType   toManageSso.navigate
 * @tjBlock  shared
 * @tjUsage  navigateToManageSSO()
 */
export const navigateToManageSSO = () => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonSelectors.workspaceSettings).click();
  cy.get(commonSelectors.manageSSOOption).click();
};

export const randomDateOrTime = (format = "DD/MM/YYYY") => {
  let endDate = new Date();
  let startDate = new Date(2018, 0, 1);
  startDate = new Date(
    startDate.getTime() +
    Math.random() * (endDate.getTime() - startDate.getTime())
  );
  return moment(startDate).format(format);
};

/**
 * @tjType   folder.create
 * @tjBlock  shared
 * @tjUsage  createFolder(data.folderName)
 */
export const createFolder = (folderName) => {
  cy.intercept("POST", "/api/folders").as("folderCreated");
  cy.get(commonSelectors.createNewFolderButton).click();
  cy.clearAndType(commonSelectors.folderNameInput, folderName);
  cy.get(commonSelectors.buttonSelector(commonText.createFolderButton)).click();
  cy.wait("@folderCreated");
  cy.verifyToastMessage(
    commonSelectors.toastMessage,
    commonText.folderCreatedToast
  );
};

/**
 * @tjType   folder.delete
 * @tjBlock  shared
 * @tjUsage  deleteFolder(data.folderName)
 */
export const deleteFolder = (folderName) => {
  viewFolderCardOptions(folderName);
  cy.get(commonSelectors.deleteFolderOption(folderName)).click();
  cy.get(commonSelectors.buttonSelector(commonText.modalYesButton)).click();
  cy.wait("@folderDeleted");
  cy.verifyToastMessage(
    commonSelectors.toastMessage,
    commonText.folderDeletedToast
  );
};

/**
 * @tjType   downloadsFolder.delete
 * @tjBlock  shared
 * @tjUsage  deleteDownloadsFolder()
 */
export const deleteDownloadsFolder = () => {
  cy.exec("cd ./cypress/downloads/ && rm -rf *", {
    failOnNonZeroExit: false,
  });
};

/**
 * @tjType   toAppEditor.navigate
 * @tjBlock  shared
 * @tjUsage  navigateToAppEditor(appName)
 */
export const navigateToAppEditor = (appName) => {
  cy.get(commonSelectors.appCard(appName))
    .trigger("mousehover")
    .trigger("mouseenter")
    .find(commonSelectors.editButton)
    .click({ force: true });
  if (Cypress.env("environment") === "Community") {
    cy.intercept("GET", "/api/data-sources").as("appDs");
    cy.wait("@appDs", { timeout: 15000 });
    cy.skipEditorPopover();
  } else {
    cy.intercept("GET", "/api/app-environments/**").as("appDs");
    cy.wait("@appDs", { timeout: 15000 });
    cy.skipEditorPopover();
  }
};

/**
 * @tjBlock  shared
 * @tjUsage  viewAppCardOptions(data.rename)
 */
export const viewAppCardOptions = (appName) => {
  if (Cypress.env("environment") !== "Community") {
    // waitForElement's 2nd arg is a plain number, not an options object —
    // passing { timeout } nests it and Cypress rejects `[object Object]`.
    cy.waitForElement('[data-cy="icon-home"]', 10000);
  }
  const cardSelector = `[data-cy="${cyParamName(appName)}-card"]`;
  cy.contains(".homepage-app-card", appName, { timeout: 20000 }).within(() => {
    cy.get(cardSelector).parent().realHover();
    cy.get('[data-cy="app-card-menu-icon"]')
      .should("be.visible")
      .should("not.be.disabled");
  });
  // On the Modules list a click on the card opens the module, so only hover there.
  cy.location("pathname").then((pathname) => {
    cy.contains(".homepage-app-card", appName).within(() => {
      if (pathname.includes("/modules")) {
        cy.get(cardSelector).parent().realHover();
      } else {
        cy.get(cardSelector).click().realHover();
      }
      cy.get('[data-cy="app-card-menu-icon"]').click();
    });
  });
};

/**
 * @tjBlock  shared
 * @tjUsage  viewFolderCardOptions(data.folderName)
 */
export const viewFolderCardOptions = (folderName) => {
  cy.get(commonSelectors.folderListcard(folderName))
    .parent()
    .within(() => {
      cy.get(commonSelectors.folderCardOptions(folderName)).invoke("click");
    });
};

/**
 * @tjType   modal.verify
 * @tjBlock  shared
 * @tjUsage  verifyModal(commonText.createFolder, commonText.createFolderButton, commonSelectors.folderNameInput)
 */
export const verifyModal = (title, buttonText, inputFiledSelector) => {
  cy.get(commonSelectors.modalComponent).should("be.visible");
  cy.get(commonSelectors.modalTitle(title))
    .should("be.visible")
    .and("have.text", title);
  cy.get(commonSelectors.buttonSelector(commonText.closeButton)).should(
    "be.visible"
  );
  cy.get(commonSelectors.buttonSelector(commonText.cancelButton))
    .should("be.visible")
    .and("have.text", commonText.cancelButton);
  cy.get(commonSelectors.buttonSelector(buttonText))
    .first()
    .should("be.visible")
    .and("have.text", buttonText);

  if (inputFiledSelector) {
    cy.get(inputFiledSelector).should("be.visible");
  }
};

export const verifyConfirmationModal = (messagse) => {
  cy.get(commonSelectors.modalComponent).should("be.visible");
  cy.get(commonSelectors.modalMessage)
    .should("be.visible")
    .and("have.text", messagse);
  cy.get(commonSelectors.buttonSelector(commonText.cancelButton))
    .should("be.visible")
    .and("have.text", commonText.cancelButton);
  cy.get(commonSelectors.buttonSelector(commonText.modalYesButton))
    .should("be.visible")
    .and("have.text", commonText.modalYesButton);
};

/**
 * @tjType   modal.close
 * @tjBlock  shared
 * @tjUsage  closeModal(commonText.closeButton)
 */
export const closeModal = (buttonText) => {
  cy.get(commonSelectors.buttonSelector(buttonText)).click();
  cy.get(commonSelectors.modalComponent).should("not.exist");
};

/**
 * @tjType   modal.cancel
 * @tjBlock  shared
 * @tjUsage  cancelModal(commonText.cancelButton)
 */
export const cancelModal = (buttonText) => {
  cy.get(commonSelectors.buttonSelector(buttonText)).click();
  cy.get(commonSelectors.modalComponent).should("not.exist");
};

export const navigateToAuditLogsPage = () => {
  cy.get(profileSelector.profileDropdown).invoke("show");
  cy.contains("Audit Logs").click();
  cy.url().should("include", path.auditLogsPath, { timeout: 1000 });
};

export const manageUsersPagination = (email) => {
  cy.wait(200);
  cy.get("body").then(($email) => {
    if ($email.text().includes(email)) {
      cy.log("First page");
    } else {
      cy.get(commonSelectors.nextPageArrow).click();
      manageUsersPagination(email);
    }
  });
};

/**
 * @tjType   user.search
 * @tjBlock  shared
 * @tjUsage  searchUser(data.email)
 */
export const searchUser = (email) => {
  cy.clearAndType(commonSelectors.inputUserSearch, email);
  cy.wait(1000);
};

/**
 * @tjType   appCardOption.select
 * @tjBlock  shared
 * @tjUsage  selectAppCardOption(data.appName, commonSelectors.appCardOptions(commonText.exportAppOption))
 */
export const selectAppCardOption = (appName, appCardOption) => {
  viewAppCardOptions(appName);
  cy.get(appCardOption).should("be.visible").click();
};

export const navigateToDatabase = () => {
  cy.get(commonSelectors.databaseIcon).click();
  cy.url().should("include", path.database);
};
export const randomValue = () => {
  return Math.floor(Math.random() * (1000 - 100) + 100) / 100;
};

export const verifyTooltip = (selector, message) => {
  cy.get(selector)
    .trigger("mouseover", { timeout: 2000 })
    .trigger("mouseover")
    .then(() => {
      cy.get(".tooltip-inner").last().should("have.text", message);
    });
};

export const pinInspector = () => {
  cy.get(commonWidgetSelector.sidebarinspector).click();
  cy.get(commonSelectors.inspectorPinIcon).click();
  cy.wait(500);

  cy.get("body").then(($body) => {
    if (!$body.find(commonSelectors.inspectorPinIcon).length > 0) {
      cy.get(commonWidgetSelector.sidebarinspector).click();
      cy.get(commonSelectors.inspectorPinIcon).click();
    }
  });
  cy.hideTooltip();
};

export const navigateToworkspaceConstants = () => {
  cy.get(commonSelectors.workspaceSettingsIcon).click();
  cy.get(commonSelectors.workspaceConstantsOption).click();
};

/**
 * @tjType   app.release
 * @tjBlock  shared
 * @tjUsage  releaseApp()
 */
export const releaseApp = () => {
  cy.ifEnv("Enterprise", () => {
    appPromote("development", "production");
    cy.waitForElement(multiEnvSelector.environmentsTag("production"));
    cy.get(multiEnvSelector.environmentsTag("production")).click();
  });
  cy.ifEnv("Community", () => {
    cy.waitForElement(multiEnvSelector.environmentsTag("development"));
    cy.get(multiEnvSelector.environmentsTag("development")).click();
  });

  cy.waitForElement(commonSelectors.releaseButton);
  cy.get(commonSelectors.releaseButton).click();
  cy.get(commonSelectors.yesButton).click();
  cy.verifyToastMessage(commonSelectors.toastMessage, "Version v1 released");
  cy.wait(1000);
};

export const verifyTooltipDisabled = (selector, message) => {
  cy.get(selector)
    .trigger("mouseover", { force: true })
    .then(() => {
      cy.get(".tooltip-inner").last().should("have.text", message);
    });
};

/**
 * @tjType   inputField.fill
 * @tjBlock  shared
 * @tjUsage  fillInputField(googleSsoConfig)
 */
export const fillInputField = (data) => {
  Object.entries(data).forEach(([key, value]) => {
    const labelSelector = `[data-cy="${cyParamName(key)}-label"]`;
    const inputSelector = `[data-cy="${cyParamName(key)}-input"]`;
    cy.get(labelSelector).should("contain", key);
    cy.get(inputSelector).type(`{selectall}{backspace}${value}`);
  });
};

export const navigateToSettingPage = () => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonEeSelectors.instanceSettingIcon).click();
  cy.get(commonSelectors.pageSectionHeader).should("be.visible");
};

/**
 * @tjType   instanceSettings.update
 * @tjBlock  shared
 * @tjUsage  apiUpdateInstanceSettings({customLogoutUrl: ''})
 */
export const apiUpdateInstanceSettings = (variables) => {
  cy.getAuthHeaders().then((headers) => {
    cy.request({
      method :"PATCH", 
      url:`${Cypress.env("server_host")}/api/login-configs/instance-general`,
      headers: headers,
      body: {
        ...variables
      }
    }).then((response) => {
      expect(response.status).to.equal(200);
    });
  })
}

/**
 * @tjBlock  shared
 * @tjUsage  sanitize(fake.firstName)
 */
export const sanitize = (str) => str.toLowerCase().replace(/[^A-Za-z]/g, "");
