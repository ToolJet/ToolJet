import { profileSelector } from "Selectors/platform/profile";
import * as profile from "Support/utils/profile";
import * as common from "Support/utils/common";
import { profileText } from "Texts/platform/profile";
import { commonSelectors } from "Selectors/common";
import { fake } from "Fixtures/fake";
import { commonText } from "Texts/common";
import { onboardingSelectors } from "Selectors/platform/onboarding";
import { apiUpdateProfile } from "Support/utils/platform/apiUtils/commonApi";

describe("Profile Settings", () => {
  const randomFirstName = fake.firstName;
  const randomLastName = fake.lastName;
  const avatarImage = "cypress/fixtures/Image/tooljet.png";
  beforeEach(() => {
    cy.viewport(1400, 1900);
    cy.defaultWorkspaceLogin();
    cy.apiUpdateProfile({
      firstName: "The",
      lastName: "Developer",
    });
    cy.getUserIdByEmail("dev@tooljet.io").then((userId) => {
      Cypress.env("userIdDev", userId);

    });
  });

  afterEach(() => {
    cy.apiLogin();
    cy.apiUpdateProfile({
      firstName: "The",
      lastName: "Developer",
    });
  });

  // neeed to reset and seed db after 1 run (as password changes will get 401 error )
  it("Should verify the elements on profile settings page and name reset functionality", () => {
    cy.visit("/my-workspace/profile-settings");
    cy.wait(2000);

    profile.profilePageElements();
    cy.get(profileSelector.updateButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.nameSuccessToast
    );

    cy.get(profileSelector.userNameInput).clear();
    cy.get(profileSelector.updateButton).click();
    cy.verifyToastMessage(commonSelectors.toastMessage, "Name can't be empty!");

    cy.clearAndType(profileSelector.userNameInput, randomFirstName);
    cy.get(profileSelector.updateButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.nameSuccessToast
    );
    cy.get(profileSelector.userNameInput).verifyVisibleElement(
      "have.value",
      randomFirstName
    );

    cy.clearAndType(profileSelector.userNameInput, profileText.userName);
    cy.get(profileSelector.avatarUploadField).selectFile(avatarImage);
    cy.get(profileSelector.updateButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.nameSuccessToast
    );
    cy.get(profileSelector.userNameInput).verifyVisibleElement(
      "have.value",
      profileText.userName
    );
    common.navigateToManageUsers();
    cy.clearAndType(commonSelectors.inputUserSearch, "dev@tooljet.io");
    cy.get(commonSelectors.avatarImage).should("have.css", "background-image")
    profile.removeAvatar();
    common.logout();
  });

  it("Should verify the password reset functionality", () => {
    common.navigateToProfile();
    cy.waitForElement(profileSelector.newPasswordField);
    cy.wait(500);

    cy.get(profileSelector.currentPasswordField).should("have.value", "");
    cy.get(profileSelector.newPasswordField).should("have.value", "");
    cy.get(profileSelector.currentPasswordField).should("have.value", "");

    cy.clearAndType(profileSelector.currentPasswordField, profileText.password);
    cy.get(profileSelector.currentPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.newPasswordField).should("have.value", "");
    cy.get(profileSelector.confirmPasswordField).should("have.value", "");
    cy.get(profileSelector.changePasswordButton).should("be.disabled");

    cy.get(profileSelector.currentPasswordField).clear();
    cy.clearAndType(profileSelector.newPasswordField, profileText.password);
    cy.get(profileSelector.currentPasswordField).should("have.value", "");
    cy.get(profileSelector.newPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.confirmPasswordField).should("have.value", "");
    cy.get(profileSelector.changePasswordButton).should("be.disabled");

    cy.get(profileSelector.newPasswordField).clear();
    cy.clearAndType(profileSelector.confirmPasswordField, profileText.password);
    cy.get(profileSelector.currentPasswordField).should("have.value", "");
    cy.get(profileSelector.newPasswordField).should("have.value", "");
    cy.get(profileSelector.confirmPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.changePasswordButton).should("be.disabled");

    cy.get(profileSelector.confirmPasswordField).clear();
    cy.clearAndType(profileSelector.currentPasswordField, profileText.password);
    cy.clearAndType(profileSelector.newPasswordField, profileText.password);
    cy.get(profileSelector.currentPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.newPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.confirmPasswordField).should("have.value", "");
    cy.get(profileSelector.changePasswordButton).should("be.disabled");

    cy.get(profileSelector.currentPasswordField).clear();
    cy.clearAndType(profileSelector.newPasswordField, profileText.password);
    cy.clearAndType(profileSelector.confirmPasswordField, profileText.password);
    cy.get(profileSelector.currentPasswordField).should("have.value", "");
    cy.get(profileSelector.newPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.confirmPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.changePasswordButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.currentPasswordFieldEmptyToast
    );

    cy.get(profileSelector.currentPasswordField).clear();
    cy.get(profileSelector.newPasswordField).clear();
    cy.clearAndType(profileSelector.currentPasswordField, profileText.password);
    cy.clearAndType(profileSelector.confirmPasswordField, profileText.password);
    cy.get(profileSelector.newPasswordField).should("have.value", "");
    cy.get(profileSelector.currentPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.confirmPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.changePasswordButton).should("be.disabled");

    cy.clearAndType(profileSelector.currentPasswordField, profileText.password);
    cy.clearAndType(profileSelector.newPasswordField, profileText.password);
    cy.clearAndType(profileSelector.confirmPasswordField, profileText.password);
    cy.get(profileSelector.currentPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.newPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.confirmPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.changePasswordButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.samePasswordErrorToast
    );

    cy.clearAndType(profileSelector.currentPasswordField, profileText.password);
    cy.clearAndType(profileSelector.newPasswordField, profileText.newPassword);
    cy.clearAndType(
      profileSelector.confirmPasswordField,
      profileText.newPassword
    );
    cy.get(profileSelector.currentPasswordField).should(
      "have.value",
      profileText.password
    );
    cy.get(profileSelector.newPasswordField).should(
      "have.value",
      profileText.newPassword
    );
    cy.get(profileSelector.confirmPasswordField).should(
      "have.value",
      profileText.newPassword
    );
    cy.get(profileSelector.changePasswordButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.passwordSuccessToast
    );

    // Changing the password signs the user out of every session, so there is no UI logout to click.
    cy.wait(2000);

    cy.waitForElement(onboardingSelectors.loginPasswordInput);
    cy.wait(500);

    cy.get(onboardingSelectors.loginPasswordInput, { timeout: 20000 })
      .should("be.visible")
      .click();
    cy.clearAndType(onboardingSelectors.loginEmailInput, commonText.email);
    cy.clearAndType(
      onboardingSelectors.loginPasswordInput,
      commonText.password
    );
    cy.get(onboardingSelectors.signInButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.loginErrorToast
    );

    cy.clearAndType(
      onboardingSelectors.loginPasswordInput,
      profileText.newPassword
    );
    cy.get(onboardingSelectors.signInButton).click();
    common.navigateToProfile();

    cy.clearAndType(
      profileSelector.currentPasswordField,
      profileText.newPassword
    );
    cy.clearAndType(profileSelector.newPasswordField, profileText.password);
    cy.clearAndType(profileSelector.confirmPasswordField, profileText.password);
    cy.get(profileSelector.changePasswordButton).click();
    cy.verifyToastMessage(
      commonSelectors.toastMessage,
      profileText.passwordSuccessToast
    );

    cy.waitForElement(onboardingSelectors.loginPasswordInput);
    cy.wait(500); //wait for toast to disappear if any

    cy.appUILogin(commonText.email, profileText.password);
    common.logout();
  });
});
