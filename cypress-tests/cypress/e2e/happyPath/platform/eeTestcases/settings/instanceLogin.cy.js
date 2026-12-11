import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import { dashboardSelector } from "Selectors/platform/dashboard";
import { logout, apiUpdateInstanceSettings } from "Support/utils/common";
import { allowPersonalWorkspace, passwordToggle, updateInstanceSettings, trunOffAllowPersonalWorkspace } from "Support/utils/platform/eeCommon";


describe('Instance Login', () => {
    let data = {};
    beforeEach(() => {
        data = {
            firstName: fake.firstName,
            email: fake.email.toLowerCase().replaceAll("[^A-Za-z]", ""),
            workspaceName: fake.lastName.toLowerCase().replace(/[^A-Za-z]/g, ""),
            workspaceSlug: fake.lastName.toLowerCase().replace(/[^A-Za-z]/g, ""),
        };
        cy.intercept('GET', '/api/library_apps').as('appLibrary');
        cy.apiLogin();
        cy.visit('/');
    });
    after(() => {
        cy.apiLogin();
        apiUpdateInstanceSettings({customLogoutUrl: ''});
    });

    it('should let users create a workspace only while the personal workspace setting is on [ATC-01]', () => {
        // Enable personal workspace
        cy.apiUpdateLicense("valid");
        allowPersonalWorkspace(true);
        cy.apiFullUserOnboarding(data.firstName, data.email, "builder");
        cy.apiLogout();

        cy.apiLogin(data.email);
        cy.visit('/');
        cy.get(commonSelectors.workspaceName).click();
        cy.get(commonSelectors.addWorkspaceButton).should('be.visible').click({force: true});
        cy.get(commonSelectors.workspaceNameinput).clear().type(data.workspaceName);
        cy.wait(1000);
        cy.get(dashboardSelector.workspaceSlugInputField)
            .clear()
            .type(data.workspaceSlug);
        cy.wait(1000);
        cy.intercept("POST", "/api/organizations").as("createWorkspace");
        cy.get(dashboardSelector.createWorkspaceButton)
            .should("be.enabled")
            .click();
        cy.wait("@createWorkspace").its("response.statusCode").should("eq", 201);
        cy.visit(`/${data.workspaceSlug}`);
        cy.get(commonSelectors.workspaceName).verifyVisibleElement(
            "have.text",
            data.workspaceName
        );
        cy.url().should("eq", `${Cypress.config("baseUrl")}/${data.workspaceSlug}`);
        cy.apiLogout();

        // Disable personal workspace from the instance settings page
        cy.apiLogin();
        cy.visit('/');
        cy.intercept("PATCH", "/api/instance-settings").as("saveInstanceSettings");
        trunOffAllowPersonalWorkspace();
        cy.wait("@saveInstanceSettings").its("response.statusCode").should("eq", 200);
        cy.task("dbConnection", {
            dbconfig: Cypress.env("app_db"),
            sql: "SELECT value FROM instance_settings WHERE key='ALLOW_PERSONAL_WORKSPACE';",
        }).then((resp) => expect(resp.rows[0].value).to.eq("false"));
        cy.apiLogout();

        cy.apiLogin(data.email);
        cy.visit('/');
        cy.get(commonSelectors.workspaceName).click();
        cy.get(commonSelectors.addWorkspaceButton).should('not.exist');
        cy.request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/organizations`,
            body: { name: `${data.workspaceName}x`, slug: `${data.workspaceSlug}x` },
            failOnStatusCode: false,
        }).its("status").should("eq", 403);
        cy.apiLogout();

        allowPersonalWorkspace(true);
    });

    it('Should verify instance signup and password login configuration', () => {
        //Verify Signup flag
        updateInstanceSettings('ENABLE_SIGNUP', 'true');
        cy.apiLogout();

        cy.visit('/');
        cy.get(commonSelectors.createAnAccountLink).should('be.visible');


        //Disable signup
        updateInstanceSettings('ENABLE_SIGNUP', 'false');
        cy.visit('/');
        cy.get(commonSelectors.createAnAccountLink).should('not.exist');

        //Password login configuration
        cy.apiLogin();
        passwordToggle(false);
        cy.apiLogout();


        cy.visit('/');
        cy.get("form[class='form-input-area']").should('not.exist');


        cy.apiLogin();
        passwordToggle(true);
        cy.apiLogout();


        cy.visit('/');
        cy.get("form[class='form-input-area']").should('be.visible');
    });

    it('Should verify workspace login and custom logout configurations', () => {
        //Workspace login configuration
        updateInstanceSettings('ENABLE_WORKSPACE_LOGIN_CONFIGURATION', 'false');
        cy.reload();
        cy.get(commonSelectors.settingsIcon).click();
        cy.get(commonSelectors.workspaceSettings).click();
        cy.get(commonSelectors.manageSSOOption).should('not.exist');

        updateInstanceSettings('ENABLE_WORKSPACE_LOGIN_CONFIGURATION', 'true');
        cy.reload();
        cy.get(commonSelectors.manageSSOOption).should('be.visible');


        //Set Custom logout url
        apiUpdateInstanceSettings({customLogoutUrl: 'https://www.google.com/'});
        cy.wait(1000);
        logout();
        cy.url().should('include', 'https://www.google.com/');
        

        //Reset custom logout url
        cy.apiLogin();
        cy.visit('/');
        apiUpdateInstanceSettings({customLogoutUrl: ''});
        cy.wait(1000);
        logout();
        cy.url().should('include', `${Cypress.config("baseUrl")}/login`);

    });

});