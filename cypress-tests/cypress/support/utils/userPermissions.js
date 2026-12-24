import { commonSelectors, commonWidgetSelector } from "Selectors/common";
import { workspaceConstantsSelectors } from "Selectors/platform/workspaceConstants";
import { addAndVerifyConstants } from "Support/utils/workspaceConstants";
import { groupsSelector } from "Constants/selectors/platform/manageGroups";
import { navigateToManageGroups } from "Support/utils/common";
import { versionSwitcherSelectors } from "Constants/selectors/platform/version";
import { multiEnvSelector } from "Constants/selectors/platform/eeCommon";
import { onboardingSelectors } from "Selectors/platform/onboarding";
import { commonText } from "Texts/common";

export const constantsOperations = {
  createConstant: (name, value) => {
    cy.get(commonSelectors.workspaceConstantsIcon).click();
    addAndVerifyConstants(name, value);
  },

  deleteConstant: (name) => {
    cy.get(workspaceConstantsSelectors.constDeleteButton(name)).click();
    cy.get(commonSelectors.yesButton).click();
  },
};

// Permission verification helpers
export const verifyPermissions = {
  checkAppPermissions: (shouldExist = true) => {
    const assertion = shouldExist ? "exist" : "not.exist";
    cy.get(commonSelectors.appCreateButton).should(assertion);
  },

  checkFolderPermissions: (shouldExist = true) => {
    const assertion = shouldExist ? "exist" : "not.exist";
    cy.get(commonSelectors.createNewFolderButton).should(assertion);
  },

  checkConstantsPermissions: (shouldExist = true) => {
    const assertion = shouldExist ? "exist" : "not.exist";
    cy.get(commonSelectors.workspaceConstantsIcon).should(assertion);
  },

  checkSettingsAccess: (shouldExist = true) => {
    cy.get(commonSelectors.settingsIcon).click();
    cy.get(commonSelectors.workspaceSettings).should(
      shouldExist ? "exist" : "not.exist"
    );
  },
};

/**
 * @tjType   groupPermissionInput.get
 * @tjBlock  shared
 * @tjUsage  getGroupPermissionInput(true, false)
 */
export const getGroupPermissionInput = (isEnterprise, flag) => {
  return isEnterprise
    ? {
      appCreate: flag,
      appDelete: flag,
      appPromote: flag,
      appRelease: flag,
      workflowCreate: flag,
      workflowDelete: flag,
      dataSourceCreate: flag,
      dataSourceDelete: flag,
      folderCreate: flag,
      folderDelete: flag,
      orgConstantCRUD: flag,
      workflowFolderCreate: flag,
      workflowFolderDelete: flag,
      tjdbCRUD: flag,
      moduleFolderCreate: flag,
      moduleFolderDelete: flag,
      moduleCreate: flag,
      moduleDelete: flag,
      dataSourceFolderCreate: flag,
      dataSourceFolderDelete: flag,
    }
    : {
      appCreate: flag,
      appDelete: flag,
      folderCreate: flag,
      folderDelete: flag,
      orgConstantCRUD: flag,
    };
};

/**
 * @tjType   builderPermissions.verify
 * @tjBlock  shared
 * @tjUsage  verifyBuilderPermissions(data.appName, data.folderName, data.firstName, data.appName, true)
 */
export const verifyBuilderPermissions = (
  appName,
  folderName,
  constName,
  constValue,
  isAdmin = false
) => {
  verifyBasicPermissions(true);

  // App operations
  cy.apiCreateApp(appName);
  cy.apiDeleteApp();

  // Folder operations
  cy.apiCreateFolder(folderName);
  cy.apiDeleteFolder();

  // Constants management
  cy.get(commonSelectors.workspaceConstantsIcon).click();
  addAndVerifyConstants(constName, constValue);
  cy.get(workspaceConstantsSelectors.constDeleteButton(constName)).click();
  cy.get(commonSelectors.yesButton).click();

  cy.ifEnv("Enterprise", () => {
    cy.apiCreateDataSource(
      `${Cypress.env("server_host")}/api/data-sources`,
      appName,
      "restapi",
      [{ key: "url", value: "https://jsonplaceholder.typicode.com/users" }]
    );
    cy.apiDeleteDataSource(appName);

    cy.apiCreateWorkflow(appName);
    cy.apiDeleteWorkflow(appName);
  });

  verifySettingsAccess(isAdmin);
  cy.get(commonSelectors.workspaceSettings).click();
  cy.get(commonSelectors.manageSSOOption).should("not.exist");
};

/**
 * @tjType   basicPermissions.verify
 * @tjBlock  shared
 * @tjUsage  verifyBasicPermissions(false)
 */
export const verifyBasicPermissions = (canCreate = true) => {
  cy.get(commonSelectors.appCreateButton).should(
    canCreate ? "be.enabled" : "not.exist"
  );
  cy.get(commonSelectors.createNewFolderButton).should(
    canCreate ? "exist" : "not.exist"
  );
  cy.get('[data-cy="database-icon"]').should(canCreate ? "exist" : "not.exist");

  cy.ifEnv("Enterprise", () => {
    cy.get(commonSelectors.globalDataSourceIcon).should(
      canCreate ? "exist" : "not.exist"
    );
    cy.get(commonSelectors.workspaceConstantsIcon).should(
      canCreate ? "exist" : "not.exist"
    );
  });
};

/**
 * @tjType   settingsAccess.verify
 * @tjBlock  shared
 * @tjUsage  verifySettingsAccess(false)
 */
export const verifySettingsAccess = (shouldExist = true) => {
  cy.get(commonSelectors.settingsIcon).click();
  cy.get(commonSelectors.workspaceSettings).should(
    shouldExist ? "exist" : "not.exist"
  );
};

/**
 * @tjType   environmentTags.verify
 * @tjBlock  shared
 * @tjUsage  verifyEnvironmentTagsInGranularUI("Admin", envTags)
 */
export const verifyEnvironmentTagsInGranularUI = (groupName, environmentTags) => {
  navigateToManageGroups();
  cy.get(groupsSelector.groupLink(groupName)).click();
  cy.get(groupsSelector.permissionsLink).click();
  cy.get(groupsSelector.granularLink).click();

  cy.get(groupsSelector.granularAccessPermission).within(() => {
    cy.get(groupsSelector.environmentTagsContainer).should('be.visible');
    cy.get('.environment-tag').should('have.length', environmentTags.length);
    cy.get('.environment-tag').each(($el, index) => {
      cy.wrap($el).should('have.text', environmentTags[index]);
    });
  });
};


/**
 * @tjType   environmentAccess.verify
 * @tjBlock  shared
 * @tjUsage  verifyEnvironmentAccess(environments, { appName: data.appName, canEdit: true, appId: appId1 })
 */
export const verifyEnvironmentAccess = (environments, options = {}) => {
  const defaults = {
    // Specs that run in their own workspace set workspaceSlug (createSpecWorkspace)
    workspaceName: Cypress.env("workspaceSlug") || "my-workspace",
    componentName: "text1",
    canEdit: true,
    appId: Cypress.env("appId"),
    appName: undefined,
    version: "v1",
    canAllView: true,
    allowedEnvironment: "staging"
  };
  const opts = {
    ...defaults,
    ...options,
    // use nullish coalescing so false/"" are not overwritten
    workspaceName: options.workspaceName ?? defaults.workspaceName,
    componentName: options.componentName ?? defaults.componentName,
    canEdit: options.canEdit ?? defaults.canEdit,
    appId: options.appId ?? defaults.appId,
    appName: options.appName ?? defaults.appName,
    version: options.version ?? defaults.version,
    canAllView: options.canAllView ?? defaults.canAllView,
    allowedEnvironment: options.allowedEnvironment ?? defaults.allowedEnvironment
  };
  verifyAppBuilderAccess(environments, opts);
  verifyPreviewAccess(environments, opts);
  verifyPreviewURLAccess(environments, opts);
};
// Polls the Radix trigger's data-state for up to 1.5s and yields whether it opened, without failing.
const tooltipOpened = (selector) =>
  cy.get(selector).parent().then(
    ($trigger) =>
      new Cypress.Promise((resolve) => {
        const start = Date.now();
        const check = () => {
          if (/open/.test($trigger.attr("data-state") || "")) resolve(true);
          else if (Date.now() - start > 1500) resolve(false);
          else setTimeout(check, 100);
        };
        check();
      })
  );

// A hoverable Radix tooltip closes only on a pointer move after the one that leaves its trigger, so move twice.
const moveMouseAway = () => {
  cy.get("body").realMouseMove(5, 5, { position: "topLeft" });
  cy.get("body").realMouseMove(10, 10, { position: "topLeft" });
};

// In the editor the tooltip is the Radix app-builder tooltip, opened by a real pointer on the button's wrapper.
// Hover twice: a Radix tooltip that just closed ignores the first move onto the next trigger. The version
// popover re-renders when its versions request returns, which closes the tooltip, so hover again until it opens.
const hoverUntilTooltip = (selector, tries = 4) => {
  cy.get(selector).parent().realHover({ position: "center" });
  cy.get(selector).parent().realHover({ position: "left" });
  tooltipOpened(selector).then((opened) => {
    if (!opened && tries > 1) {
      moveMouseAway();
      hoverUntilTooltip(selector, tries - 1);
    }
  });
};

const assertRestrictedTooltip = (selector, env) => {
  const message = `Access to ${env} environment is restricted. Contact admin to know more.`;
  cy.get(selector).should("be.disabled");
  hoverUntilTooltip(selector);
  cy.get(".app-builder-tooltip").should("be.visible").and("contain", message);
  moveMouseAway();
  cy.contains(".app-builder-tooltip", message).should("not.exist");
};


export const verifyAppBuilderAccess = (envNames, { workspaceName, canEdit, appId }) => {

  if (!canEdit) {
    cy.visit(`/${workspaceName}/apps/${appId}`, { failOnStatusCode: false });
    cy.url().should("match", /\/error\/restricted(-preview)?/);
    cy.get('[data-cy="modal-header"]').should("be.visible").and("contain.text", "Restricted access");
    return;
  }
  cy.get(versionSwitcherSelectors.versionSwitcherButton).click();
  envNames.forEach((envName) => {
    const envSelector = `[data-cy="${envName.name}-environment-name"]`;
    if (envName.hasAccess) cy.get(envSelector).should("be.enabled");
    else assertRestrictedTooltip(envSelector, envName.name);
  });
}

const assertEnvRestrictedTooltip = (envButton, env) => {
  envButton.find(multiEnvSelector.envNameDropdown)
    .should("have.css", "cursor", "not-allowed")
    .trigger("mouseover", { force: true });

  cy.get("div.tooltip-inner")
    .should("be.visible")
    .and("contain", `Access to ${env} environment is restricted. Contact admin to know more.`);

  envButton.trigger("mouseout", { force: true });
  cy.get("div.tooltip-inner").should("not.exist");
};

export const verifyPreviewAccess = (
  envNames,
  { appId, componentName, canEdit, appName, version, canAllView, allowedEnvironment }
) => {
  const openPreviewSettingsIfClosed = () => {
    cy.get("body").then(($body) => {
      if ($body.find("div.preview-settings-overlay").length === 0) {
        cy.get(commonSelectors.previewSettings).should("be.visible").click();
      }
    });
  };
  const openEnvDropdown = () => {
    cy.get("body").then(($body) => {
      if (!$body.find(multiEnvSelector.selectedEnvName).length) {
        cy.get(multiEnvSelector.envContainer).should("be.visible").click();
      }
    });
  };

  if (canEdit) {
    cy.wait(2000);
    cy.get(commonWidgetSelector.editorPreviewLink)
      .first()
      .should("have.attr", "href")
      .and("match", /env=.+&version=.+/);
    cy.openInCurrentTab(commonWidgetSelector.previewButton);
  } else {
    if (canAllView === false) return;

    // stable: go straight to preview URL, avoid hover/new-tab behavior
    const previewUrl = `${Cypress.config("baseUrl")}/applications/${appId}/home?env=${allowedEnvironment}&version=${version}`;
    cy.visit(previewUrl, { failOnStatusCode: false });
  }

  envNames.forEach((envName) => {
    openPreviewSettingsIfClosed();
    openEnvDropdown();

    const envButton = cy.contains(
      '[data-cy="env-name-list"] button',
      new RegExp(`^${envName.name}$`, "i")
    );

    if (envName.hasAccess) {
      envButton.should("be.enabled").click();
      cy.get(commonWidgetSelector.draggableWidget(componentName)).should("contain", envName.name);
    } else {
      assertEnvRestrictedTooltip(envButton, envName.name);
    }
  });
};

export const verifyPreviewURLAccess = (envNames, { appId, componentName, version }) => {
  envNames.forEach((envName) => {
    const previewUrl = `${Cypress.config("baseUrl")}/applications/${appId}/home?env=${envName.name}&version=${version}`;

    cy.visit(previewUrl);

    if (envName.hasAccess) {
      cy.url().should('include', `/applications/${appId}/home`);
      cy.url().should('include', `env=${envName.name}`);
      cy.get(commonWidgetSelector.draggableWidget(componentName))
        .should("contain", `${envName.name}`);
    } else {
      cy.url().should("match", /\/error\/restricted(-preview)?/);

      cy.get('[data-cy="modal-header"]')
        .should('be.visible')
        .and('contain.text', 'Restricted access');
    }
  });

};

/**
 * @tjBlock  shared
 * @tjUsage  signup(user1, email1)
 */
export const signup = (name, email) => {
  cy.get(commonSelectors.createAnAccountLink, { timout: 10000 }).click();
  cy.wait(2000);
  cy.get(onboardingSelectors.nameInput, { timeout: 1000 }).should(
    "not.be.disabled",
  );
  cy.get(onboardingSelectors.nameInput).clear();
  cy.get(onboardingSelectors.nameInput).type(name);

  cy.clearAndType(onboardingSelectors.loginEmailInput, email);
  cy.clearAndType(
    onboardingSelectors.loginPasswordInput,
    commonText.password,
    { timeout: 10000 },
  );
  cy.get(commonSelectors.signUpButton).click();
};
