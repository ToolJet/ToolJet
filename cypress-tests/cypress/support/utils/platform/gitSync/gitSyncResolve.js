import { gitSyncSelectors as GS } from "Selectors/platform/gitSyncSelectors";
import { gitSyncText } from "Texts/platform/gitSync";
import {
  setupGitSyncSpec,
  createAppOnBranchViaAPI,
  listAppsOnBranchViaAPI,
} from "Support/utils/platform/gitSync/gitSyncSeed";
import { configureGitSyncViaAPI } from "Support/utils/platform/gitSync/gitSyncSetup";

/**
 * Isolated spec workspace where `appNames` are created while git sync is OFF, then
 * GitHub is connected. A git-off app lands on the workspace's default branch with a
 * co_relation_id and is_synced=false; connecting keeps the same default-branch row and only renames it.
 * Call in `beforeEach()`; pair with `teardownGitSyncSpec()` in `afterEach()`.
 *
 * @tjType gitSyncSpec.setupWithPreGitApps
 * @tjBlock gitSync
 * @tjUsage setupPreGitAppsSpec({ specKey: "unsynced", appNames: [a, b] }).then((c) => (ctx = c))
 * @tjDom none - workspace + POST /api/apps (git off) + git-sync config
 * @param {{specKey:string, appNames:string[], mode?:"single"|"multi"}} opts
 * @returns {Cypress.Chainable<{prefix, baseBranch, workspaceId, workspaceSlug, orgGitId, defaultBranch, preGitApps:Object<string,string>}>}
 *   preGitApps maps app name → app id
 */
export const setupPreGitAppsSpec = ({ specKey, appNames, mode = "multi" }) =>
  setupGitSyncSpec({ specKey, skipConfigure: true }).then((ctx) => {
    ctx.preGitApps = {};
    return cy
      .wrap(appNames, { log: false })
      .each((name) =>
        createAppOnBranchViaAPI(name).then((app) => {
          ctx.preGitApps[name] = app.id;
        }),
      )
      .then(() => configureGitSyncViaAPI({ branchName: ctx.baseBranch, mode }))
      .then(({ orgGitId, defaultBranch }) => {
        ctx.orgGitId = orgGitId;
        ctx.defaultBranch = defaultBranch;
        return ctx;
      });
  });

/**
 * The dashboard's per-app sync flag: true once the app's default-branch DRAFT
 * (version_type=version) has is_synced=true. Drives the red unsynced icon.
 *
 * @tjType app.syncStateOnBranch
 * @tjBlock gitSync
 * @tjUsage getAppSyncStateViaAPI(appId, ctx.defaultBranch.id).then((s) => s.isAppSynced)
 * @tjDom none - GET /api/apps?branch_id=
 * @returns {Cypress.Chainable<{name:string, isAppSynced:boolean}|null>}
 */
export const getAppSyncStateViaAPI = (appId, branchId) =>
  listAppsOnBranchViaAPI(branchId).then((apps) => {
    const app = apps.find((a) => a.id === appId);
    return app ? { name: app.name, isAppSynced: !!(app.is_app_synced ?? app.isAppSynced) } : null;
  });

/**
 * Push an unsynced app from its dashboard row to a NEW branch through the
 * "Push unsynced apps to GitHub" modal. Does not wait for the result — callers assert
 * the toast. The modal creates the branch off the default branch, pushes the app's
 * default-branch draft, pulls the new branch and switches to it
 *
 * @tjType gitSyncUI.pushUnsyncedApp
 * @tjBlock gitSync
 * @tjUsage pushUnsyncedAppViaUI(appName, `${ctx.prefix}-push`)
 * @tjDom [data-cy="<app>-row"] → button "Click to push app to git" (clicked again until GET /api/app-git/validate-push goes out) → [data-cy="push-apps-branch-input"] → [data-cy="push-apps-create-branch"] → [data-cy="push-apps-submit"]
 */
// The dashboard can redraw its rows right after it loads, and a click that lands on the icon being
// replaced is lost: no validate-push request, no modal. Click again until the request goes out.
const clickUnsyncedBadgeUntilValidated = (appName, attempt = 1) => {
  cy.get(GS.appCard(appName)).find(GS.unsyncedBadge).should("be.visible").click();
  cy.wait(1500, { log: false });
  cy.get("@validatePush.all", { log: false }).then((calls) => {
    if (calls.length > 0) return;
    expect(attempt, `validate-push sent after clicking the unsynced icon of ${appName}`).to.be.lessThan(3);
    clickUnsyncedBadgeUntilValidated(appName, attempt + 1);
  });
};

export const pushUnsyncedAppViaUI = (appName, branchName) => {
  cy.intercept("GET", "**/api/app-git/validate-push/**").as("validatePush");
  cy.get(GS.appCard(appName), { timeout: 30000 }).should("be.visible");
  clickUnsyncedBadgeUntilValidated(appName);
  cy.get(GS.pushAppsModalTitle, { timeout: 30000 })
    .should("be.visible")
    .and("contain.text", gitSyncText.pushUnsyncedAppsTitle);
  cy.get(GS.pushAppsModal).should("contain.text", appName);
  cy.get(GS.pushAppsSubmit).should("be.disabled");
  cy.get(GS.pushAppsBranchInput).should("be.enabled").type(branchName);
  cy.get(GS.pushAppsCreateBranch).should("be.visible").and("contain.text", branchName).click();
  cy.get(GS.pushAppsBranchInput).should("have.value", branchName);
  cy.get(GS.pushAppsSubmit).should("be.enabled").click();
};

/**
 * In the open pull conflict modal, tick the syncable row for `appName` and press
 * "Sync selected". The modal then calls /workspace-branches/resolve-conflicts and
 * reloads the page.
 *
 * @tjType gitSyncUI.syncConflictFromRemote
 * @tjBlock gitSync
 * @tjUsage syncAppConflictFromGitRemoteViaUI(appName)
 * @tjDom .conflict-row-header "App name - '<app>'" → .conflict-row-checkbox → [data-cy="conflict-sync-selected-button"]
 */
export const syncAppConflictFromGitRemoteViaUI = (appName) => {
  cy.get(GS.conflictSyncSelectedBtn)
    .should("contain.text", gitSyncText.syncSelected(0))
    .and("be.disabled");
  cy.contains(GS.conflictRowHeader, gitSyncText.conflictAppNameRow(appName))
    .find(GS.conflictRowCheckbox)
    .check();
  cy.intercept("POST", "**/api/workspace-branches/resolve-conflicts").as("resolveConflicts");
  cy.get(GS.conflictSyncSelectedBtn)
    .should("contain.text", gitSyncText.syncSelected(1))
    .and("be.enabled")
    .click();
  cy.wait("@resolveConflicts").then(({ request, response }) => {
    expect(response.statusCode, `resolve-conflicts ${JSON.stringify(request.body)} → ${JSON.stringify(response.body)}`).to.be.oneOf([200, 201]);
  });
};
