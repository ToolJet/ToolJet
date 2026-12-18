import { commonSelectors } from "Selectors/common";
import { fake } from "Fixtures/fake";
import { viewAppCardOptions } from "Support/utils/common";
import { commonText } from "Texts/common";

import { importSelectors } from "Selectors/platform/exportImport";
import { importText } from "Texts/platform/exportImport";

describe("App creation", () => {
    const data = {};
    const appFile = "cypress/fixtures/templates/one_version.json";

    beforeEach(() => {
        cy.defaultWorkspaceLogin();
        cy.skipWalkthrough();
        cy.viewport(2000, 1900);
    });

    // The redesigned dialogs have no close (X) button; Escape is the other way out besides Cancel.
    const dismissDialogWithEscape = () => {
        cy.get(commonSelectors.appNameInput).type("{esc}");
        cy.get('[role="dialog"]').should("not.exist");
    };

    const pickTemplate = () => {
        cy.clearAndType('[data-cy="search-input-field"]', "Major incident");
        cy.get('[data-cy="major-incident-management-list-item"]').click();
        cy.get('[data-cy="create-application-from-template-button"]').click();
    };

    it("Should verify create, rename and clone app flow", () => {
        data.appName = `${fake.companyName}-App`;
        data.rename = `New-${data.appName}`;
        data.cloneAppName = `cloned-${data.appName}`;

        cy.get(commonSelectors.appCreateButton).click();
        // The dialog title renders "{icon} {title}", so its text starts with a space.
        cy.get(commonSelectors.createAppTitle).should("be.visible").invoke("text").invoke("trim").should("eq", commonText.createApp);
        cy.get(commonSelectors.appNameLabel).verifyVisibleElement(
            "have.text",
            commonText.appName
        );
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.attr",
            "placeholder",
            commonText.enterAppName
        );
        cy.get(commonSelectors.appNameInfoLabel).verifyVisibleElement(
            "have.text",
            commonText.appNameInfoLabel
        );
        cy.get(commonSelectors.cancelButton).verifyVisibleElement(
            "have.text",
            commonText.cancelButton
        );
        cy.get(commonSelectors.createAppButton).verifyVisibleElement(
            "have.text",
            commonText.createApp
        );
        cy.get(commonSelectors.createAppButton).should("be.disabled");

        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        dismissDialogWithEscape();

        cy.get(commonSelectors.appCreateButton).click();
        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        cy.get(commonSelectors.cancelButton).click();

        cy.get(commonSelectors.appCreateButton).click();
        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        cy.get(commonSelectors.createAppButton).should("be.enabled").click();

        cy.backToApps();
        // cy.ifEnv(["Enterprise", "Cloud"], () => { cy.get('.basic-plan-migration-banner').invoke('css', 'display', 'none') });
        cy.wait(1000);
        viewAppCardOptions(data.appName);
        cy.get(commonSelectors.appCardOptions("Rename app")).verifyVisibleElement(
            "have.text",
            commonText.renameApp
        );
        cy.get(commonSelectors.appCardOptions("Rename app")).click();
        cy.get(commonSelectors.renameApptitle).verifyVisibleElement(
            "have.text",
            commonText.renameApp
        );
        cy.get(commonSelectors.appNameLabel).verifyVisibleElement(
            "have.text",
            commonText.appName
        );
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            data.appName
        );
        cy.get(commonSelectors.appNameInfoLabel).verifyVisibleElement(
            "have.text",
            commonText.appNameInfoLabel
        );
        cy.get(commonSelectors.cancelButton).verifyVisibleElement(
            "have.text",
            commonText.cancelButton
        );
        cy.get(commonSelectors.dashboardRenameAppButton).verifyVisibleElement(
            "have.text",
            commonText.renameApp
        );
        cy.get(commonSelectors.dashboardRenameAppButton).should("be.disabled");

        cy.clearAndType(commonSelectors.appNameInput, data.rename);
        dismissDialogWithEscape();

        viewAppCardOptions(data.appName);
        cy.get(commonSelectors.appCardOptions("Rename app")).click();
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            data.appName
        );
        cy.clearAndType(commonSelectors.appNameInput, data.rename);
        cy.get(commonSelectors.cancelButton).click();

        viewAppCardOptions(data.appName);
        cy.get(commonSelectors.appCardOptions("Rename app")).click();
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            data.appName
        );
        cy.clearAndType(commonSelectors.appNameInput, data.rename);
        cy.get(commonSelectors.dashboardRenameAppButton).should("be.enabled").click();
        // the dashboard builds this toast from the lowercase item type
        cy.contains(commonSelectors.toastMessage, /^app name has been updated!$/i).should("be.visible");

        viewAppCardOptions(data.rename);
        cy.get(commonSelectors.appCardOptions(commonText.cloneAppOption)).click();
        cy.get(commonSelectors.cloneAppTitle).verifyVisibleElement(
            "have.text",
            commonText.cloneAppOption
        );
        cy.get(commonSelectors.appNameLabel).verifyVisibleElement(
            "have.text",
            commonText.appName
        );
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            `${data.rename}_Copy`
        );
        cy.get(commonSelectors.appNameInfoLabel).verifyVisibleElement(
            "have.text",
            commonText.appNameInfoLabel
        );
        cy.get(commonSelectors.cancelButton).verifyVisibleElement(
            "have.text",
            commonText.cancelButton
        );
        cy.get(commonSelectors.cloneAppButton).verifyVisibleElement(
            "have.text",
            commonText.cloneAppOption
        );
        cy.get(commonSelectors.cloneAppButton).should("be.enabled");

        cy.clearAndType(commonSelectors.appNameInput, data.rename);
        dismissDialogWithEscape();

        viewAppCardOptions(data.rename);
        cy.get(commonSelectors.appCardOptions(commonText.cloneAppOption)).click();
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            `${data.rename}_Copy`
        );
        cy.clearAndType(commonSelectors.appNameInput, data.cloneAppName);
        cy.get(commonSelectors.cancelButton).click();

        viewAppCardOptions(data.rename);
        cy.get(commonSelectors.appCardOptions(commonText.cloneAppOption)).click();
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            `${data.rename}_Copy`
        );
        cy.clearAndType(commonSelectors.appNameInput, data.cloneAppName);
        cy.get(commonSelectors.cloneAppButton).should("be.enabled").click();

        cy.backToApps();
        //cy.ifEnv(["Enterprise", "Cloud"], () => { cy.get('.basic-plan-migration-banner').invoke('css', 'display', 'none') });
        cy.wait(1000);

        cy.get(commonSelectors.appCreateButton, { timeout: 20000 }).click();
        cy.clearAndType(commonSelectors.appNameInput, data.rename);
        // A taken name shows under App name in every edition (the server answers 409).
        cy.get(commonSelectors.createAppButton).click();
        cy.get(commonSelectors.appNameErrorLabel).verifyVisibleElement(
            "have.text",
            "App name already exists"
        );
        cy.get(commonSelectors.createAppButton).should("be.disabled");
        cy.get(commonSelectors.cancelButton).click();
    });
    it("Should verify the import app flow", () => {
        data.appName = `${fake.companyName}-App`;

        cy.get(importSelectors.dropDownMenu).click();
        cy.get(importSelectors.importOptionLabel).click();
        cy.get(importSelectors.importOptionInput).eq(0).selectFile(appFile, {
            force: true,
        });

        cy.get(importSelectors.importAppTitle).should("be.visible").invoke("text").invoke("trim").should("eq", "Import app");
        cy.get(commonSelectors.appNameLabel).verifyVisibleElement(
            "have.text",
            commonText.appName
        );
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            "one_version"
        );
        cy.get(commonSelectors.appNameInfoLabel).verifyVisibleElement(
            "have.text",
            commonText.appNameInfoLabel
        );
        cy.get(commonSelectors.cancelButton).verifyVisibleElement(
            "have.text",
            commonText.cancelButton
        );
        cy.get(commonSelectors.importAppButton).verifyVisibleElement(
            "have.text",
            "Import app"
        );
        cy.get(commonSelectors.importAppButton).should("be.enabled");

        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        dismissDialogWithEscape();

        cy.get(importSelectors.dropDownMenu).click();
        cy.get(importSelectors.importOptionLabel).click();
        cy.get(importSelectors.importOptionInput).eq(0).selectFile(appFile, {
            force: true,
        });
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            "one_version"
        );
        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        cy.get(commonSelectors.cancelButton).click();

        cy.get(importSelectors.dropDownMenu).click();
        cy.get(importSelectors.importOptionLabel).click();
        cy.get(importSelectors.importOptionInput).eq(0).selectFile(appFile, {
            force: true,
        });
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            "one_version"
        );
        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        cy.get(commonSelectors.importAppButton).should("be.enabled").click();
        cy.contains(commonSelectors.toastMessage, importText.appImportedToastPattern).should("be.visible");
        cy.backToApps();
    });
    it("should verify the templates app creation", () => {
        data.appName = `${fake.companyName}-App`;

        cy.get(importSelectors.dropDownMenu).click();
        cy.get(commonSelectors.chooseFromTemplateButton).click();
        pickTemplate();

        cy.wait(1000);
        cy.get(commonSelectors.CreateAppFromTemplateButton).should("be.visible").invoke("text").invoke("trim").should("eq", "Create from template");
        cy.get(commonSelectors.appNameLabel).verifyVisibleElement(
            "have.text",
            commonText.appName
        );
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.value",
            "Major incident management"
        );
        cy.get(commonSelectors.appNameInfoLabel).verifyVisibleElement(
            "have.text",
            commonText.appNameInfoLabel
        );
        cy.get(commonSelectors.cancelButton, { timoeut: 2000 }).verifyVisibleElement(
            "have.text",
            commonText.cancelButton
        );
        cy.get(commonSelectors.createFromTemplateSubmit).verifyVisibleElement(
            "have.text",
            commonText.createApp
        );
        cy.get(commonSelectors.createFromTemplateSubmit).should("be.enabled");

        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        dismissDialogWithEscape();

        cy.get(importSelectors.dropDownMenu).click();
        cy.get(commonSelectors.chooseFromTemplateButton).click();
        pickTemplate();
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.attr",
            "placeholder",
            commonText.enterAppName
        );
        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        cy.get(commonSelectors.cancelButton).click();

        cy.get(importSelectors.dropDownMenu).click();
        cy.get(commonSelectors.chooseFromTemplateButton).click();
        pickTemplate();
        cy.get(commonSelectors.appNameInput).verifyVisibleElement(
            "have.attr",
            "placeholder",
            commonText.enterAppName
        );
        cy.clearAndType(commonSelectors.appNameInput, data.appName);
        cy.get(commonSelectors.createFromTemplateSubmit).should("be.enabled").click();
    });
});

