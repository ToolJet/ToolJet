import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { workspaceConstantsSelectors } from "Selectors/platform/workspaceConstants";
import {
    assertTooltipText,
    importConstantsApp,
    openConstantRowMenu,
    previewAppAndVerify,
    switchToConstantTab,
    verifyConstantValueVisibility,
    verifyInputValues,
    verifySecretConstantNotResolved,
} from "Support/utils/workspaceConstants";
import { workspaceConstantsText } from "Texts/platform/workspaceConstants";
import { uiOpenDataSource } from "Support/utils/platform/dataSourceFolders";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";

import { dataSourceSelector } from "Selectors/marketplace/dataSource";
import { setUpSlug } from "Support/utils/apps";
import { releaseApp, sanitize } from "Support/utils/common";

const data = {};

describe("Workspace constants", () => {
    const envVar = Cypress.env("environment");
    data.constName = fake.firstName.toLowerCase().replaceAll("[^A-Za-z]", "");
    data.newConstvalue = `New ${data.constName}`;
    data.constantsName = fake.firstName.toLowerCase().replaceAll("[^A-Za-z]", "");
    data.constantsValue = "dJ_8Q~BcaMPd";

    beforeEach(() => {
        cy.apiLogin();
        cy.skipWalkthrough();
        cy.viewport(2000, 2400);
    });

    it("Verify env global and secrets in all areas", () => {
        // Set workspace and app data
        data.workspaceName = `${sanitize(fake.firstName)}-env-constants`;
        data.workspaceSlug = `${sanitize(fake.firstName)}-env-constants`;
        data.appName = `${fake.companyName}-App`;
        data.slug = data.appName.toLowerCase().replace(/\s+/g, "-");

        cy.apiCreateWorkspace(data.workspaceSlug, data.workspaceSlug).then((workspace) => {
            Cypress.env("workspaceId", workspace.body.organization_id);
        });
        cy.visit(data.workspaceSlug);

        cy.get(commonSelectors.homePageIcon, { timeout: 20000 }).click();
        cy.wait(500);
        cy.get(commonSelectors.workspaceConstantsIcon).click();

       // Show envconstant details
        switchToConstantTab("Global");
        cy.get(workspaceConstantsSelectors.constantRevealButton("envConstant")).click();
        cy.get(workspaceConstantsSelectors.constantTableRow("envConstant")).should(
            "contain.text",
            "globalUI"
        );

        // Constants created from environment variables cannot be edited or deleted
        cy.get(workspaceConstantsSelectors.constantEditButton("envConstant")).should("be.disabled");
        openConstantRowMenu("envConstant");
        cy.contains('[role="menuitem"]', /^Delete/).should("have.attr", "aria-disabled", "true");
        cy.get("body").type("{esc}");
        assertTooltipText(
            workspaceConstantsSelectors.constantEditButton("envConstant"),
            workspaceConstantsText.envConstantTooltip
        );

        switchToConstantTab("Secrets");
        // Secret values are never revealed inline in the table (no reveal button is
        // rendered for Secret-type constants, env-sourced or not) - the value always
        // renders masked.
        cy.get(workspaceConstantsSelectors.constantRevealButton("headerValue")).should("not.exist");
        cy.get(workspaceConstantsSelectors.constantTableRow("headerValue"))
            .invoke("text")
            .should("match", /Not stored in ToolJet|\*+/);
        cy.get(workspaceConstantsSelectors.constantEditButton("headerValue")).should("be.disabled");
        openConstantRowMenu("headerValue");
        cy.contains('[role="menuitem"]', /^Delete/).should("have.attr", "aria-disabled", "true");
        cy.get("body").type("{esc}");
        assertTooltipText(
            workspaceConstantsSelectors.constantEditButton("headerValue"),
            workspaceConstantsText.envConstantTooltip
        );

        cy.get(commonSelectors.dashboardIcon).click();

        importConstantsApp("cypress/fixtures/templates/env_constants-export.json");
        cy.wait(2000);
        
        openQueriesPanel();

        //******Workflow bug*************************//

        // cy.backToApps();

        // cy.get(commonSelectors.globalWorkFlowsIcon).click();
        // importConstantsApp(
        //     "cypress/fixtures/templates/env-constants-workflow-export.json",
        //     false
        // );
        // cy.go("back");
        // cy.wait(2000);

        // cy.get(commonSelectors.dashboardIcon).click();
        // cy.get(commonSelectors.appCard("env_constants-export"))
        //     .trigger("mousehover")
        //     .trigger("mouseenter")
        //     .find(commonSelectors.editButton)
        //     .click({ force: true });
        // cy.wait(2000);

        // cy.get('[data-cy="list-query-workflows1"]').click();
        // cy.get(".workflow-select").eq(0).click();
        // cy.get('[role="option"]').contains("env-constants-workflow-export").click();

        verifyInputValues(3, 6, "Development environment testing");
        verifySecretConstantNotResolved("textinput2");

        // cy.get(".collapse-icon").click({ force: true });
        cy.get('[data-cy="pages-icon-workflow"]').click();
        cy.get('[data-cy="draggable-widget-textinput1"]').should('be.visible')
        // cy.get('[data-cy="draggable-widget-textinput1"]').verifyVisibleElement(
        //     "have.value",
        //     "Development environment testing"
        // );

        cy.get('[data-cy="pages-icon-home"]').click();
        previewAppAndVerify(3, 6, "Development environment testing");
        cy.get('[data-cy="pages-icon-workflow"]').click();
        cy.get('[data-cy="draggable-widget-textinput1"]').should('be.visible')
        // cy.get('[data-cy="draggable-widget-textinput1"]').verifyVisibleElement(
        //     "have.value",
        //     "Development environment testing"
        // );
        cy.go("back");
        // Going back lands on the home page and reloads the editor; release only once that has happened
        cy.url({ timeout: 30000 }).should("match", /\/home\?version=/);
        cy.get('[data-cy="draggable-widget-textinput1"]', { timeout: 30000 }).should("be.visible");
        releaseApp();
        setUpSlug(data.slug);
        cy.forceClickOnCanvas();
        cy.backToApps();

        // Verify constants/secrets visibility in datasource form
        cy.get(commonSelectors.globalDataSourceIcon).click();
        uiOpenDataSource("env_constants");
        verifyConstantValueVisibility(
            dataSourceSelector.baseUrlTextField,
            "http://130.131.160.149:4000/development"
        );
        verifyConstantValueVisibility(
            '[value="{{constants.headerKey}}"]',
            "customHeader"
        );
        verifyConstantValueVisibility(
            '[value="{{constants.headerValue}}"]',
            "key=value"
        );
        cy.get(commonSelectors.globalDataSourceIcon).click();
        uiOpenDataSource("env_secret");
        verifyConstantValueVisibility(
            dataSourceSelector.baseUrlTextField,
            workspaceConstantsText.secretsHiddenText
        );
        verifyConstantValueVisibility(
            '[value="{{secrets.headerKey}}"]',
            workspaceConstantsText.secretsHiddenText
        );
        verifyConstantValueVisibility(
            '[value="{{secrets.headerValue}}"]',
            workspaceConstantsText.secretsHiddenText
        );

        cy.visitSlug({
            actualUrl: `${Cypress.config("baseUrl")}/applications/${data.slug}`,
        });
        cy.wait(3000);

        verifyInputValues(3, 6, "Production environment testing");
        cy.get('[data-cy="pages-icon-workflow"]').click();
        cy.get('[data-cy="draggable-widget-textinput1"]').should('be.visible')
        // cy.get('[data-cy="draggable-widget-textinput1"]').verifyVisibleElement(
        //     "have.value",
        //     "Production environment testing"
        // );
    });
});