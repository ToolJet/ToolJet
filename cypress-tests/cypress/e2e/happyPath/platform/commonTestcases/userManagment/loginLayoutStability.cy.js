import { commonSelectors } from 'Selectors/common';
import { onboardingSelectors } from 'Selectors/platform/onboarding';
import { fake } from 'Fixtures/fake';

// The sign-in forms are centred vertically (OnboardingUIWrapper's .auth-pages-wrapper),
// so an inline error that changes the form's height moves every field while the user types.
describe('Login page layout stability', () => {
  const topOf = ($el) => $el[0].getBoundingClientRect().top;

  // Records where each element sits, and returns a check that none of them has moved since
  const recordTops = (selectors, onRecorded) => {
    const tops = {};
    selectors.forEach((selector) => cy.get(selector).then(($el) => (tops[selector] = topOf($el))));
    cy.then(() =>
      onRecorded(() =>
        selectors.forEach((selector) =>
          cy.get(selector).should(($el) => expect(topOf($el)).to.be.closeTo(tops[selector], 0.5))
        )
      )
    );
  };

  beforeEach(() => {
    // Viewport of the original report (Chrome on macOS, 1633x885)
    cy.viewport(1633, 885);
  });

  it('keeps the form still while email and password errors appear and clear', () => {
    cy.visit('/login');
    cy.get(commonSelectors.signInHeader).should('be.visible');

    recordTops([commonSelectors.signInHeader, onboardingSelectors.signInButton], (expectFormStill) => {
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

  it('keeps the MCP workspace sign-in still while its error appears and clears', () => {
    // An AI client opens the shared login with a consent return path. The workspace entry shows only
    // when MCP OAuth is on and the connection has no workspace yet (McpOAuth/loginContext.js), so the
    // flag and the two connection responses are stubbed; the page itself is real.
    const requestId = 'W'.repeat(43);
    const workspaceHeader = "[data-cy='sign-in-to-your-workspace-header']";
    const workspaceInput = "[data-cy='workspace-url-input']";
    const workspaceError = "[role='alert']";

    cy.intercept('GET', '**/api/config', (req) => {
      delete req.headers['if-none-match'];
      req.continue((res) => {
        res.body.MCP_OAUTH_ENABLED = 'true';
      });
    });
    cy.intercept('GET', `**/api/mcp-oauth/interactions/${requestId}`, {
      organizationId: null,
      csrfToken: 'stub-csrf',
    });
    cy.intercept('POST', `**/api/mcp-oauth/interactions/${requestId}/workspace`, { statusCode: 400, body: {} });

    cy.visit(`/login?oauth_reauthenticate=1&redirectTo=${encodeURIComponent(`/mcp/consent?request=${requestId}`)}`);
    cy.contains('button', 'Select a workspace to sign in').click();
    cy.get(workspaceHeader).should('be.visible');

    recordTops([workspaceHeader, workspaceInput, onboardingSelectors.continueButton], (expectFormStill) => {
      // Error copy comes from WorkspaceLogin.jsx
      cy.get(onboardingSelectors.continueButton).click();
      cy.get(workspaceError).should('have.text', 'Enter your workspace URL.');
      expectFormStill();

      cy.get(workspaceInput).type('a');
      cy.get(workspaceError).should('have.text', '');
      expectFormStill();

      // The longer server error wraps to two lines
      cy.get(workspaceInput).clear().type('acme.example/missing');
      cy.get(onboardingSelectors.continueButton).click();
      cy.get(workspaceError).should('contain.text', 'This workspace or connection link is unavailable');
      expectFormStill();

      cy.get(workspaceInput).type('s');
      cy.get(workspaceError).should('have.text', '');
      expectFormStill();
    });
  });
});
