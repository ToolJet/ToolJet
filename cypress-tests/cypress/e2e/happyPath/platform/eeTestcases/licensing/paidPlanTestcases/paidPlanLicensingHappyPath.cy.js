import { fake } from "Fixtures/fake";
import { commonSelectors, commonWidgetSelector } from "Selectors/common";
import {
  commonEeSelectors,
  multiEnvSelector,
  instanceSettingsSelector,
  whiteLabellingSelectors,
} from "Selectors/platform/eeCommon";
import { licenseSelectors } from "Selectors/platform/license";
import { groupsSelector } from "Selectors/platform/manageGroups";
import { usersSelector } from "Selectors/platform/manageUsers";
import { workspaceConstantsSelectors } from "Selectors/platform/workspaceConstants";
import * as common from "Support/utils/common";
import {
  getLicenseExpiryDate,
  switchTabs,
  verifyAccessTab,
  verifyDomainTab,
  verifyLicenseTab,
  verifyResourceLimit,
  verifyResourceLimitDialog,
  verifySubTabsAndStoreCurrentLimits,
  verifyTotalLimitsWithPlan,
} from "Support/utils/license";
import { settingsText, workspaceSettingsText } from "Texts/common";
import { licenseText } from "Texts/platform/license";
import { workflowSelector } from "Selectors/platform/workflows";
import { visitItemsDashboard } from "Support/utils/platform/itemsDashboard";
import { visitWorkflowsList } from "Support/utils/workflows/workflowDashboard";

describe("License Page", () => {
  const data = {
    appName1: `${fake.companyName}-License-App-1`,
    workflowName: `${fake.companyName}-Workflow`,
  };

  beforeEach(() => {
    cy.apiLogin();
    cy.apiDeleteAllApps();
    cy.apiCreateApp(data.appName1);
    cy.apiCreateWorkflow(data.workflowName);
    cy.visit("/my-workspace");
  });

  afterEach(() => {
    cy.apiDeleteWorkflow(data.workflowName);
  });

  it("Should verify license page elements with the paid plan", () => {
    cy.writeFile("cypress/fixtures/license/currentLimits.json", {});

    cy.apiUpdateLicense("validWithLimits");

    getLicenseExpiryDate().then((expectedText) => {
      common.navigateToSettingPage();
      cy.get(licenseSelectors.listOfItems(licenseText.license)).click();
      cy.get(licenseSelectors.expiryStatus).should("have.text", expectedText);
    });

    cy.contains(licenseText.licenseOverviewTitle).should("be.visible");
    cy.get(commonSelectors.breadcrumbPageTitle).should(
      "have.text",
      licenseText.license
    );
    cy.get(licenseSelectors.comparePlansText)
      .should("be.visible")
      .and("contain.text", licenseText.comparePlansText);

    switchTabs(licenseText.licenseKeyLabel);
    verifyLicenseTab();

    switchTabs(licenseText.limitsTabTitle);
    const limitSubTabs = [
      "aiCredits",
      "apps",
      "workspaces",
      "users",
      "workflows",
      "tables",
    ];
    limitSubTabs.forEach((subTab) => {
      verifySubTabsAndStoreCurrentLimits(
        licenseText.limitsTab[`${subTab}SubTab`],
        licenseText[`${subTab}SubTab`]
      );
    });

    switchTabs(licenseText.accessTabTitle);
    verifyAccessTab(true);

    switchTabs(licenseText.domainTabTitle);
    verifyDomainTab();
  });

  it("Should verify banners and tooltips with the paid plan", () => {
    const planName = "Enterprise";
    verifyResourceLimitDialog("workspaces", planName, () => {
      cy.get(commonSelectors.workspaceName).click();
      cy.get(commonSelectors.addWorkspaceButton).should("be.visible").click();
    });

    visitItemsDashboard("front-end");
    verifyResourceLimitDialog("apps", planName, () => {
      cy.get(commonSelectors.appCreateButton).click();
    });

    visitWorkflowsList();
    verifyResourceLimitDialog("workflows", planName, () => {
      cy.get(workflowSelector.workflowsCreateButton).click();
    });

    common.navigateToManageUsers();
    cy.get(usersSelector.buttonAddUsers).click();
    verifyResourceLimit("builders", planName, "usage");

    cy.reload();

    common.navigateToManageGroups();
    cy.get(groupsSelector.createNewGroupButton).should("be.enabled");

    cy.get(
      licenseSelectors.listOfItems(workspaceSettingsText.customStylesListItem)
    ).click();
    cy.get(licenseSelectors.paidFeatureButton).should("not.exist");
    cy.get(commonSelectors.saveButton).should("be.enabled");

    cy.get(
      licenseSelectors.listOfItems(
        workspaceSettingsText.configureGitSyncListItem
      )
    ).click();
    cy.get(licenseSelectors.paidFeatureButton).should("not.exist");

    cy.get(
      licenseSelectors.listOfItems(workspaceSettingsText.themesListItem)
    ).click();
    cy.get(commonEeSelectors.createNewThemeButton).should("be.enabled");

    common.navigateToSettingPage();
    cy.get(licenseSelectors.listOfItems(settingsText.allUsersListItem)).click({
      force: true,
    });

    verifyTotalLimitsWithPlan(["builders", "end-users", "user"], planName);

    cy.get(
      licenseSelectors.listOfItems(settingsText.manageInstanceSettingsListItem)
    ).click();
    cy.get(licenseSelectors.paidFeatureButton).should("not.exist");
    cy.get(instanceSettingsSelector.allowWorkspaceToggle)
      .eq(0)
      .should("not.be.checked");

    cy.get(
      licenseSelectors.listOfItems(settingsText.whiteLabellingListItem)
    ).click();
    cy.get(licenseSelectors.paidFeatureButton).should("not.exist");
    cy.get(whiteLabellingSelectors.appLogoInput).should("be.enabled");

    cy.get(commonSelectors.workspaceConstantsIcon).click();

    cy.get(licenseSelectors.listOfItems("staging"))
      .should("be.visible")
      .and("not.be.disabled");
    cy.get(licenseSelectors.listOfItems("staging")).click();
    cy.get(workspaceConstantsSelectors.addNewConstantButton).should(
      "be.enabled"
    );

    cy.get(licenseSelectors.listOfItems("production"))
      .should("be.visible")
      .and("not.be.disabled");
    cy.get(licenseSelectors.listOfItems("production")).click();
    cy.get(workspaceConstantsSelectors.addNewConstantButton).should(
      "be.enabled"
    );

    cy.get(commonSelectors.dashboardIcon).click();
    cy.get(commonSelectors.settingsIcon).click();
    cy.get(commonEeSelectors.auditLogIcon).should("be.visible").click();
    cy.get(commonSelectors.pageSectionHeader).should("have.text", "Audit logs");

    cy.openApp(data.appName1);

    cy.get(multiEnvSelector.environmentsTag("development")).click();
    cy.get(multiEnvSelector.environmentsTag("staging")).within(() => {
      cy.get(commonWidgetSelector.enterpriseGradientSmIcon).should("not.exist");
    });
    cy.get(multiEnvSelector.environmentsTag("production")).within(() => {
      cy.get(commonWidgetSelector.enterpriseGradientSmIcon).should("not.exist");
    });

  });
});
