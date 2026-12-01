// ***********************************************************
// This example support/index.js is processed and
// loaded automatically before your test files.
//
// This is a great place to put global configuration and
// behavior that modifies Cypress.
//
// You can change the location of this file or turn off
// automatically serving support files with the
// 'supportFile' configuration option.
//
// You can read more here:
// https://on.cypress.io/configuration
// ***********************************************************

// Import commands.js using ES2015 syntax:
import "cypress-real-events/support";
import "cypress-real-events";

import "../commands/commands";
import "../commands/apiCommands";
import "../commands/appbuilder/appbuilderCommands";
import "../commands/appbuilder/appbuilderApiCommands";
import "../commands/appbuilder/codemirrorCommands";
import "../commands/workflows/workflowsApiCommands";
import "../commands/workflows/workflowCommands";

import '../commands/platform/platformApiCommands';
import '../commands/platform/cloudApiCommands';

import '../commands/marketplace/marketplaceAPICommands';
import '../commands/marketplace/marketplaceCommands';

import '../commands/platform/gitSyncCommands';
import '../commands/platform/gitSyncAppCommands';

// Git-sync specs call the GitHub API with Cypress.env("GITHUB_TOKEN"). When the
// GitHub App credentials are set, replace it with a short-lived installation
// token made from them, so no personal access token is needed. Without them,
// the GITHUB_TOKEN from the env file is used as before.
before(() => {
  if (!Cypress.spec.relative.includes("/gitSync/")) return;
  const appId = Cypress.env("GITHUB_APP_ID");
  const installationId = Cypress.env("GITHUB_APP_INSTALLATION_ID");
  const privateKey = Cypress.env("GITHUB_PRIVATE_KEY");
  if (!appId || !installationId || !privateKey) return;
  cy.task("githubAppToken", { appId, installationId, privateKey }, { log: false }).then(
    (token) => {
      Cypress.env("GITHUB_TOKEN", token);
    }
  );
});

// Browser-side cy.realDragAndDrop / cy.realDrag commands. Real HTML5 drag
// via CDP — the only reliable way to trigger react-dnd's html5 backend from
// Cypress.
import 'cypress-real-dnd/commands';

// cypress-live-reporter — browser side; inert unless the plugin injects Cypress.env('clr')
import 'cypress-live-reporter/support';

// Alternatively you can use CommonJS syntax:
// require('./commands')
Cypress.on("uncaught:exception", (err, runnable) => {
  return false;
});
