import { profileSelector } from "Selectors/platform/profile";
import { profileText } from "Texts/platform/profile";

export const profilePageElements = () => {
  for (const elements in profileSelector.profileElements) {
    cy.get(profileSelector.profileElements[elements]).verifyVisibleElement(
      "have.text",
      profileText.profileElements[elements]
    );
  }
  cy.get(profileSelector.updateButton).verifyVisibleElement(
    "have.text",
    profileText.updateButton
  );
  cy.get(profileSelector.changePasswordButton).verifyVisibleElement(
    "have.text",
    profileText.changePasswordButton
  );
  cy.get(profileSelector.userNameInput).verifyVisibleElement(
    "have.value",
    profileText.userName
  );

  cy.get(profileSelector.emailInput).verifyVisibleElement(
    "have.value",
    profileText.email
  );
  cy.get(profileSelector.currentPasswordField)
    .should("be.visible")
    .should("be.visible");
  cy.get(profileSelector.newPasswordField)
    .should("be.visible")
    .should("be.visible");
};


export const extApiUpdateUser = (userEmail = '', userIdCached = Cypress.env('userIdDev')) => {
  cy.request({
    method: 'PATCH',
    url: `${Cypress.env("server_host")}/api/ext/user/:${userIdCached}`,
    headers: {
      'Authorization': `Basic ${Cypress.env('AUTH_TOKEN')}`,
      'Content-Type': 'application/json'
    },
    body: {
      name: 'The Developer',
      email: 'dev@tooljet.io',
      password: 'password',
      status: 'active'
    }
  });
}

export const resetPasswordToDefault = (
  email = "dev@tooljet.io",
  defaultPassword = profileText.password,
  changedPassword = profileText.newPassword
) => {
  const authenticate = (password) =>
    cy.request({
      method: "POST",
      url: `${Cypress.env("server_host")}/api/authenticate/`,
      body: { email, password, redirectTo: "/" },
      failOnStatusCode: false,
    });

  authenticate(defaultPassword).then((res) => {
    if (res.isOkStatusCode) {
      // Already on the default password; nothing to restore.
      return;
    }
    authenticate(changedPassword).then((loginRes) => {
      expect(
        loginRes.status,
        "login with the changed password to restore the default"
      ).to.be.oneOf([200, 201]);
      Cypress.env("workspaceId", loginRes.body.current_organization_id);

      cy.getCookie("tj_auth_token").then((cookie) => {
        cy.request({
          method: "PATCH",
          url: `${Cypress.env("server_host")}/api/profile/password`,
          headers: {
            "Content-Type": "application/json",
            "Tj-Workspace-Id": Cypress.env("workspaceId"),
            Cookie: `tj_auth_token=${cookie.value}`,
          },
          body: { currentPassword: changedPassword, newPassword: defaultPassword },
        }).then((patchRes) => {
          expect(
            patchRes.status,
            "restore the default password"
          ).to.be.oneOf([200, 201]);
        });
      });
      // Changing the password ends this session; clear the cookie so the follow-up login is clean.
      cy.clearCookies();
    });
  });
};

export const removeAvatar = (userEmail = "dev@tooljet.io") => {
  cy.getUserIdByEmail(userEmail, "user").then((userId) => {
    return cy.task("dbConnection", {
      dbconfig: Cypress.env("app_db"),
      sql: `UPDATE users SET avatar_id = NULL WHERE id = '${userId}';`,
    });
  });
};
