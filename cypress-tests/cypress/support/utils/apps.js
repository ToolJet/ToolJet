import { commonWidgetSelector } from "Selectors/common";
import { appPromote } from "Support/utils/platform/multiEnv";

const slugValidations = [
  { input: "", error: "App slug can't be empty" },
  { input: "_2#", error: "Special characters are not accepted." },
  { input: "t ", error: "Cannot contain spaces" },
  { input: "T", error: "Only lowercase letters are accepted." },
];

/**
 * @tjType   slugValidations.verify
 * @tjBlock  shared
 * @tjUsage  verifySlugValidations(commonWidgetSelector.appSlugInput)
 */
export const verifySlugValidations = (inputSelector) => {
  slugValidations.forEach(({ input, error }) => {
    cy.get(inputSelector).clear();
    if (input) cy.clearAndType(inputSelector, input);
    cy.wait(500);
    cy.get(commonWidgetSelector.appSlugErrorLabel).verifyVisibleElement(
      "have.text",
      error
    );
  });
};

/**
 * @tjType   successfulSlugUpdate.verify
 * @tjBlock  shared
 * @tjUsage  verifySuccessfulSlugUpdate(Cypress.env("workspaceId"), data.slug)
 */
export const verifySuccessfulSlugUpdate = (workspaceId, slug) => {
  const host = resolveHost();
  cy.get('[data-cy="app-slug-accepted-label"]').verifyVisibleElement(
    "have.text",
    "Slug accepted!"
  );

  cy.wait(500);
  // cy.get(commonWidgetSelector.appLinkSucessLabel).should('be.visible');
  cy.get(commonWidgetSelector.appLinkSucessLabel).should(
    "have.text",
    "Link updated successfully!"
  );
  cy.get(commonWidgetSelector.appLinkField).verifyVisibleElement(
    "have.text",
    `${host}/${workspaceId}/apps/${slug}`
  );
};

/**
 * @tjType   urLs.verify
 * @tjBlock  shared
 * @tjUsage  verifyURLs(Cypress.env("workspaceId"), newSlug, true)
 */
export const verifyURLs = (workspaceId, slug, page) => {
  const baseUrl = Cypress.config("baseUrl");

  cy.url().should((url) => {
    expect(url.split("?")[0]).to.eq(
      page
        ? `${baseUrl}/${workspaceId}/apps/${slug}/home`
        : `${baseUrl}/${workspaceId}/apps/${slug}`
    );
  });

  cy.openInCurrentTab(commonWidgetSelector.previewButton);
  cy.ifEnv("Community", () => {
    cy.url().should("eq", `${baseUrl}/applications/${slug}/home?version=v1`);
  });
  cy.ifEnv("Enterprise", () => {
    cy.url().should(
      "eq",
      `${baseUrl}/applications/${slug}/home?env=production&version=v1`
    );
  });

  cy.visit("/my-workspace");
  cy.visitSlug({
    actualUrl: `${baseUrl}/applications/${slug}`,
  });
  cy.url().should("eq", `${baseUrl}/applications/${slug}`);
};

/**
 * @tjType   upSlug.set
 * @tjBlock  shared
 * @tjUsage  setUpSlug(data.slug)
 */
export const setUpSlug = (slug) => {
  cy.get(commonWidgetSelector.shareAppButton).click();
  cy.clearAndType(commonWidgetSelector.appNameSlugInput, slug);
  cy.get('[data-cy="app-slug-accepted-label"]')
    .should("be.visible")
    .and("have.text", "Slug accepted!");
  cy.get(commonWidgetSelector.modalCloseButton).click();
};

/**
 * @tjBlock  shared
 * @tjUsage  setupAppWithSlug(data.appName, data.slug)
 */
export const setupAppWithSlug = (
  appName,
  slug,
  appType = "private",
  makePublic = false
) => {
  const defaultLayout = {
    desktop: { top: 90, left: 9, width: 6, height: 40 },
    mobile: { top: 90, left: 9, width: 6, height: 40 },
  };
  cy.apiCreateApp(appName);
  cy.apiAddComponentToApp(appName, appType, defaultLayout, "Text", appType);

  cy.ifEnv("Enterprise", () => {
    cy.openApp(
      "",
      Cypress.env("workspaceId"),
      Cypress.env("appId"),
      commonWidgetSelector.draggableWidget(appType)
    );
    cy.apiPublishDraftVersion("v1");
    appPromote("development", "production");
  });
  cy.wait(2000);
  cy.apiReleaseApp(appName);
  cy.apiAddAppSlug(appName, slug);
  if (makePublic === true) {
    cy.apiMakeAppPublic();
  }
  cy.log(`App ${appName} with slug ${slug} is set up successfully.`);
  cy.log(`App ID: ${Cypress.env("appId")}`);
};

/**
 * @tjType   restrictedAccess.verify
 * @tjBlock  shared
 * @tjUsage  verifyRestrictedAccess(data.appName)
 */
export const verifyRestrictedAccess = (appName) => {
  cy.get('[data-cy="modal-header"]').should("have.text", "Restricted access");
  cy.get('[data-cy="back-to-home-button"]').verifyVisibleElement(
    "have.text",
    "Back to home page"
  );

  if (!appName) {
    cy.get('[data-cy="modal-description"]').should(($el) => {
      const normalizedText = $el.text().replace(/’/g, "'");
      expect(normalizedText).to.equal(
        "You don't have access to this app. Kindly contact admin to know more."
      );
    });
    return;
  }

  // Description switches once the app-details fetch resolves; .should(cb) retries until it does.
  cy.get('[data-cy="modal-description"]').should(($el) => {
    const normalizedText = $el.text().replace(/’/g, "'");
    expect(normalizedText).to.equal(
      "You don't have access to this app. Copy the app details below and share them with your admin."
    );
  });
  cy.get('[data-cy="restricted-access-details"]').should(
    "contain.text",
    `App: ${appName}`
  );
  cy.get('[data-cy="copy-app-details-button"]').click();
  cy.get('[data-cy="copy-app-details-button"]').should(
    "contain.text",
    "Copied!"
  );
};

export const onboardUserFromAppLink = (
  email,
  slug,
  workspaceName = "My workspace",
  isNonExistingUser = true
) => {
  const dbConfig = Cypress.env("app_db");

  const query = isNonExistingUser
    ? `
          SELECT u.invitation_token, o.id AS workspace_id, ou.invitation_token AS organization_token
          FROM users u
          JOIN organization_users ou ON u.id = ou.user_id
          JOIN organizations o ON ou.organization_id = o.id
          WHERE u.email = '${email}' AND o.name = '${workspaceName}';
        `
    : `
          SELECT ou.invitation_token, o.id AS workspace_id
          FROM users u
          JOIN organization_users ou ON u.id = ou.user_id
          JOIN organizations o ON ou.organization_id = o.id
          WHERE u.email = '${email}' AND o.name = '${workspaceName}';
        `;

  cy.task("dbConnection", { dbconfig: dbConfig, sql: query }).then((resp) => {
    if (!resp.rows || resp.rows.length === 0) {
      throw new Error(
        `No records found for email: ${email} and workspace: ${workspaceName}`
      );
    }

    const { invitation_token, workspace_id, organization_token } = resp.rows[0];
    const token = isNonExistingUser ? organization_token : invitation_token;
    const url = isNonExistingUser
      ? `${Cypress.config("baseUrl")}/invitations/${invitation_token}/workspaces/${organization_token}?oid=${workspace_id}&redirectTo=%2Fapplications%2F${slug}`
      : `${Cypress.config("baseUrl")}/organization-invitations/${token}?oid=${workspace_id}&redirectTo=%2Fapplications%2F${slug}`;

    cy.visit(url);
  });
};

/**
 * @tjBlock  shared
 * @tjUsage  resolveHost()
 */
export const resolveHost = () => {
  // When running behind a proxy (nginx), use the actual server host
  // Otherwise, use the baseUrl directly
  if (Cypress.env('proxy') === true) {
    return Cypress.config("server_host") || Cypress.config("baseUrl");
  }

  return Cypress.config("baseUrl");
};
