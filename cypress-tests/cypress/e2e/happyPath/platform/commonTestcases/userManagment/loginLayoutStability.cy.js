import { commonSelectors } from 'Selectors/common';
import { onboardingSelectors } from 'Selectors/platform/onboarding';
import { fake } from 'Fixtures/fake';

// The sign-in form is centred vertically (OnboardingUIWrapper's .auth-pages-wrapper),
// so an inline error that changes the form's height moves every field while the user types.
describe('Login page layout stability', () => {
  const topOf = ($el) => $el[0].getBoundingClientRect().top;

  beforeEach(() => {
    // Viewport of the original report (Chrome on macOS, 1633x885)
    cy.viewport(1633, 885);
    cy.visit('/login');
    cy.get(commonSelectors.signInHeader).should('be.visible');
  });

  it('keeps the form still while email and password errors appear and clear', () => {
    cy.get(commonSelectors.signInHeader).then(($header) => {
      cy.get(onboardingSelectors.signInButton).then(($button) => {
        const headerTop = topOf($header);
        const buttonTop = topOf($button);
        const expectFormStill = () => {
          cy.get(commonSelectors.signInHeader).should(($el) => expect(topOf($el)).to.be.closeTo(headerTop, 0.5));
          cy.get(onboardingSelectors.signInButton).should(($el) => expect(topOf($el)).to.be.closeTo(buttonTop, 0.5));
        };

        // Error copy comes from validateField in LoginForm.jsx and validatePassword in _helpers/utils.js
        cy.get(onboardingSelectors.signupEmailInput).type('not-an-email');
        cy.get("[data-cy='email-error-message']").should('have.text', 'Email is invalid');
        expectFormStill();

        cy.get(onboardingSelectors.signupEmailInput).clear().type(fake.email);
        cy.get("[data-cy='email-error-message']").should('have.text', '');
        expectFormStill();

        cy.get(onboardingSelectors.loginPasswordInput).type('a').clear();
        cy.get(onboardingSelectors.passwordError).should('have.text', 'Password is required');
        expectFormStill();

        cy.get(onboardingSelectors.loginPasswordInput).type('password');
        cy.get(onboardingSelectors.passwordError).should('not.exist');
        expectFormStill();
      });
    });
  });
});
