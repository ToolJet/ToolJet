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
import * as common from "Support/utils/common";
import {
  switchTabs,
  verifyAccessTab,
  verifyDomainTab,
  verifyLicenseTab,
  verifyResourceLimit,
  verifySubTabsAndStoreCurrentLimits,
  verifyTooltip,
  verifyTotalLimitsWithPlan,
} from "Support/utils/license";
import { navigateToEditUser } from "Support/utils/manageUsers";
import { commonText, settingsText, workspaceSettingsText } from "Texts/common";
import { licenseText } from "Texts/platform/license";
import { dashboardSelector } from "Selectors/platform/dashboard";
import { workflowSelector } from "Selectors/platform/workflows";


describe("License Page", () => {
  const data = {
    appName1: `${fake.companyName}-License-App-1`,
    workflowName: `${fake.companyName}-Workflow`,
  };
  beforeEach(() => {
    cy.apiLogin();
    cy.apiDeleteAllApps();
    for (let i = 0; i < 9; i++) {
      cy.apiCreateApp(`${data.appName1}-${i}`);
    }
    cy.visit("/my-workspace");
    cy.intercept("GET", "/api/v2/group-permissions/**").as(
      "getGroupPermissions"
    );
  });

  after(() => {
    cy.apiDeleteAllApps();
    cy.apiDeleteAllWorkflows();
  });

  it("Should verify license page elements with the basic plan", () => {

    cy.apiCreateWorkflow(data.workflowName);
    common.navigateToSettingPage();
    cy.get(licenseSelectors.listOfItems(licenseText.license)).click();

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
    verifyAccessTab();

    switchTabs(licenseText.domainTabTitle);
    verifyDomainTab();
  });

  it("Should verify banners and tooltips with the basic plan", () => {
    const planName = "basic";
    cy.get(commonSelectors.workspaceName).click();

    cy.get(commonSelectors.workspaceCount).should("be.visible");
    verifyResourceLimit("workspace", planName);

    cy.get(dashboardSelector.homePageContent).click();

    cy.get(commonSelectors.dashboardIcon).click();

    verifyResourceLimit("apps", planName);

    cy.get(workflowSelector.globalWorkFlowsIcon).click();
    cy.get(commonSelectors.breadcrumbPageTitle).should(
      "have.text",
      "All workflows"
    );
    cy.get(workflowSelector.allWorkflowsLink).should("be.visible");
    verifyResourceLimit("workflow", planName);

    common.navigateToManageUsers();
    cy.get(usersSelector.buttonAddUsers).click();
    verifyResourceLimit("builders", planName, "usage");

    cy.reload();

    common.navigateToManageGroups();
    cy.wait("@getGroupPermissions");
    cy.get(groupsSelector.createNewGroupButton).should("be.disabled", {
      timeout: 10000,
    });
    verifyTooltip(
      groupsSelector.createNewGroupButton,
      "Custom groups are not available in your plan",
      true
    );

    verifyResourceLimit(
      "custom-groups",
      planName,
      "custom-groups",
      "Custom groups & permissions are paid features"
    );

    cy.get(
      licenseSelectors.listOfItems(workspaceSettingsText.customStylesListItem)
    ).click();
    cy.get('[data-cy="modal-close"]').click();
    cy.get(licenseSelectors.paidFeatureButton).should("be.visible");

    cy.get(
      licenseSelectors.listOfItems(
        workspaceSettingsText.configureGitSyncListItem
      )
    ).click();
    cy.get(licenseSelectors.paidFeatureButton).should("be.visible");
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/git-sync/configs`,
          headers,
          body: { gitUrl: "https://github.com/example/repo.git", branchName: "main", gitType: "github_https" },
          failOnStatusCode: false,
        })
        .its("status")
        .should("eq", 451)
    );

    cy.get(
      licenseSelectors.listOfItems(workspaceSettingsText.themesListItem)
    ).click();
    verifyResourceLimit(
      "custom-themes",
      planName,
      "custom-themes",
      "Custom themes is our paid feature. Upgrade to a paid plan to add and customize themes."
    );

    common.navigateToSettingPage();
    cy.get(licenseSelectors.listOfItems(settingsText.allUsersListItem)).click({
      force: true,
    });

    verifyTotalLimitsWithPlan(["builders", "end-users", "user"], planName);

    navigateToEditUser(commonText.email);
    verifyResourceLimit(
      "edit-user",
      planName,
      "edit-user",
      "Edit user details with our paid plans. For more,"
    );

    cy.reload();
    cy.get(
      licenseSelectors.listOfItems(settingsText.manageInstanceSettingsListItem)
    ).click();
    cy.get(licenseSelectors.paidFeatureButton).should("be.visible");
    cy.get(instanceSettingsSelector.allowWorkspaceToggle).should("be.disabled");
    cy.get(
      licenseSelectors.listOfItems(settingsText.whiteLabellingListItem)
    ).click();
    cy.get(licenseSelectors.paidFeatureButton).should("be.visible");
    cy.get(whiteLabellingSelectors.appLogoInput).should("be.disabled");

    cy.get(commonSelectors.workspaceConstantsIcon).click();
    verifyTooltip(
      licenseSelectors.listOfItems("staging"),
      "Multi-environments are available only in paid plans",
      true
    );
    verifyTooltip(
      licenseSelectors.listOfItems("production"),
      "Multi-environments are available only in paid plans",
      true
    );

    cy.get(commonSelectors.dashboardIcon).click();
    cy.get(commonSelectors.settingsIcon).click();
    verifyTooltip(
      commonEeSelectors.auditLogIcon,
      "Audit logs are available only in paid plans",
      true
    );

    cy.openApp(data.appName1);

    cy.get(multiEnvSelector.environmentsTag("development")).click();
    cy.get(multiEnvSelector.environmentsTag("staging")).within(() => {
      cy.get(commonWidgetSelector.enterpriseGradientSmIcon).should("exist");
    });
    cy.get(multiEnvSelector.environmentsTag("production")).within(() => {
      cy.get(commonWidgetSelector.enterpriseGradientSmIcon).should("exist");
    });

  });
});
