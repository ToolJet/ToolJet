import '../commands/platform/platformApiCommands';

// The version popover fades out after its button drops `opened`, and fades in after it gains it. Retry until the two
// agree, so a one-off `opened` check never reads a popover that is still opening or closing and skips the click it needed.
Cypress.Commands.add('settledVersionSwitcher', () =>
  cy.get('[data-cy="version-switcher-button"]').should(($button) => {
    expect($button.hasClass('opened'), 'switcher button and popover agree').to.eq(
      Cypress.$('#version-manager-popover').length > 0
    );
  })
);
