import {
  runPrefix,
  prepareRepoViaAPI,
  deleteBranchesByPrefixViaAPI,
  mergeBranchViaAPI,
  waitForCommitMessageViaAPI,
} from "Support/utils/platform/gitSync/gitHubRepo";
import { configureGitSyncViaAPI } from "Support/utils/platform/gitSync/gitSyncSetup";
import { pollUntil } from "Support/utils/platform/gitSync/poll";
import {
  switchBranchViaAPI,
  pullWorkspaceViaAPI,
} from "Support/utils/platform/gitSync/workspaceBranch";

/**
 * Create an isolated workspace configured with git sync on its own base branch.
 * Call in `beforeEach()` so every test attempt gets its own; pair with `teardownGitSyncSpec()` in `afterEach()`.
 * Pass `baseBranch` to attach a second workspace to an existing base branch
 * (same repo, same default branch — cross-workspace pull/import cases).
 *
 * @tjType gitSyncSpec.setup
 * @tjBlock gitSync
 * @tjUsage setupGitSyncSpec({ specKey: "config", mode: "multi" }).then((c) => (ctx = c))
 * @tjDom none - GitHub ref + POST /api/organizations + git-sync config
 * @param {{specKey:string, mode?:"single"|"multi", baseBranch?:string, skipConfigure?:boolean}} opts
 *   skipConfigure: create + log in to the workspace but leave git sync unconfigured (configure-from-UI cases)
 * @returns {Cypress.Chainable<{prefix, baseBranch, workspaceId, workspaceSlug, orgGitId, defaultBranch}>}
 */
export const setupGitSyncSpec = ({ specKey, mode = "multi", baseBranch, skipConfigure = false }) => {
  const prefix = runPrefix(specKey);
  const ctx = { prefix, baseBranch, workspaceSlug: prefix };
  // Recorded up front so teardown can clean partial setups (see teardownGitSyncSpec).
  Cypress.env("gitSyncCtxs", [...(Cypress.env("gitSyncCtxs") || []), ctx]);

  // Stale refs from earlier runs are swept once per run.
  const base = baseBranch ? cy.wrap({ baseBranch }, { log: false }) : prepareRepoViaAPI(prefix);
  return base
    .then((prepared) => {
      ctx.baseBranch = prepared.baseBranch;
    })
    .then(() => cy.apiLogin())
    .then(() => cy.apiCreateWorkspace(prefix, prefix))
    .then((res) => {
      ctx.workspaceId = res.body.organization_id;
      Cypress.env("workspaceSlug", ctx.workspaceSlug);
      return cy.apiLogin(undefined, undefined, ctx.workspaceId);
    })
    .then(() => (skipConfigure ? ctx : configureGitSyncViaAPI({ branchName: ctx.baseBranch, mode })))
    .then((configured) => {
      if (!skipConfigure) {
        ctx.orgGitId = configured.orgGitId;
        ctx.defaultBranch = configured.defaultBranch;
      }
      return ctx;
    });
};

/**
 * Create a workspace with no git config (configure-from-scratch cases). It is
 * registered for `teardownGitSyncSpec()` like any other spec workspace.
 *
 * @tjType gitSyncSpec.plainWorkspace
 * @tjBlock gitSync
 * @tjUsage createPlainWorkspaceViaAPI("cfg-ui").then((ws) => ...)
 * @tjDom none - POST /api/organizations
 * @returns {Cypress.Chainable<{prefix, workspaceId, workspaceSlug}>}
 */
export const createPlainWorkspaceViaAPI = (specKey) => {
  const prefix = runPrefix(specKey);
  const ctx = { prefix, workspaceSlug: prefix };
  Cypress.env("gitSyncCtxs", [...(Cypress.env("gitSyncCtxs") || []), ctx]);
  return cy
    .apiLogin()
    .then(() => cy.apiCreateWorkspace(prefix, prefix))
    .then((res) => {
      ctx.workspaceId = res.body.organization_id;
      return loginToGitSyncSpec(ctx).then(() => ctx);
    });
};

/**
 * Re-login scoped to the spec workspace. Use in `beforeEach()`.
 *
 * @tjType gitSyncSpec.login
 * @tjBlock gitSync
 * @tjUsage loginToGitSyncSpec(ctx)
 * @tjDom none - POST /api/authenticate/:workspaceId
 */
export const loginToGitSyncSpec = (ctx) => {
  Cypress.env("workspaceSlug", ctx.workspaceSlug);
  return cy.apiLogin(undefined, undefined, ctx.workspaceId);
};

/**
 * Delete every git ref under each set-up workspace's prefix and archive the
 * workspaces registered since the last call (one test attempt). Safe after a partial setup. Use in `afterEach()`.
 *
 * @tjType gitSyncSpec.teardown
 * @tjBlock gitSync
 * @tjUsage teardownGitSyncSpec() - teardown
 * @tjDom none - GitHub ref cleanup + archive workspace
 */
export const teardownGitSyncSpec = () => {
  const ctxs = Cypress.env("gitSyncCtxs") || [];
  Cypress.env("gitSyncCtxs", []);
  ctxs.forEach((ctx) => deleteBranchesByPrefixViaAPI(ctx.prefix));
  cy.apiLogin();
  // Tolerant archive: a case may already have archived its workspace.
  return cy.wrap(ctxs, { log: false }).each((ctx) => {
    if (!ctx.workspaceId) return;
    cy.getAuthHeaders().then((headers) =>
      cy.request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/organizations/archive/${ctx.workspaceId}`,
        headers,
        body: { status: "archived" },
        failOnStatusCode: false,
      }),
    );
  });
};

/**
 * @tjType app.createOnBranch
 * @tjBlock gitSync
 * @tjUsage createAppOnBranchViaAPI(appName, branch.id).then((app) => app.id)
 * @tjDom none - cy.apiCreateBranchApp (POST /api/apps)
 */
export const createAppOnBranchViaAPI = (name, branchId, type = "front-end") =>
  cy.apiCreateBranchApp(name, branchId, { type }).then((res) => res.body);

/**
 * Export one app version (appV2 definition) — the source of truth to compare git files against.
 *
 * @tjType app.export
 * @tjBlock gitSync
 * @tjUsage exportAppViaAPI(appId, versionId, branch.id).then((appV2) => appV2.components)
 * @tjDom none - cy.apiExportBranchApp (POST /api/v2/resources/export)
 */
export const exportAppViaAPI = (appId, versionId, branchId) =>
  cy.apiExportBranchApp(appId, versionId, branchId).then((res) => res.body.app[0].definition.appV2);

/**
 * Put an app in a folder on a branch. folder-apps reads the raw `branch_id`
 * query.
 *
 * @tjType folder.addAppOnBranch
 * @tjBlock gitSync
 * @tjUsage addAppToFolderViaAPI(folderId, appId, branch.id)
 * @tjDom none - cy.apiAddBranchAppToFolder (POST /api/folder-apps?branch_id=)
 */
export const addAppToFolderViaAPI = (folderId, appId, branchId) =>
  cy.apiAddBranchAppToFolder(folderId, appId, branchId);

/**
 * Wait until `appName` is listed on `branchId`. A new branch's row appears
 * before its apps are hydrated from git.
 *
 * @tjType app.waitOnBranch
 * @tjBlock gitSync
 * @tjUsage waitForAppOnBranchViaAPI(branch.id, appName[, "module"]).then((app) => app.id)
 * @tjDom none - polls GET /api/apps?branch_id=
 */
export const waitForAppOnBranchViaAPI = (branchId, appName, type = "front-end") =>
  pollUntil(
    () => listAppsOnBranchViaAPI(branchId, type),
    (apps) => apps.some((a) => a.name === appName),
    { label: `${appName} on branch ${branchId}` },
  ).then((apps) => apps.find((a) => a.name === appName));

/**
 * POST an app create without asserting (default-branch lock cases).
 *
 * @tjType app.attemptCreateOnBranch
 * @tjBlock gitSync
 * @tjUsage attemptCreateAppOnBranchViaAPI(name, ctx.defaultBranch.id).then((res) => ...)
 * @tjDom none - cy.apiCreateBranchApp (POST /api/apps)
 */
export const attemptCreateAppOnBranchViaAPI = (name, branchId) =>
  cy.apiCreateBranchApp(name, branchId, { failOnStatusCode: false });

/**
 * Import an exported-app fixture onto a branch.
 *
 * @tjType app.importOnBranch
 * @tjBlock gitSync
 * @tjUsage importFixtureAppViaAPI("gitSync/fixture-app.json", appName, branch.id)
 * @tjDom none - cy.apiImportBranchApp (POST /api/v2/resources/import)
 */
export const importExportViaAPI = (exported, appName, branchId) =>
  cy.apiImportBranchApp(exported, appName, branchId).then((res) => res.body?.imports?.app?.[0]?.id);

export const importFixtureAppViaAPI = (fixturePath, appName, branchId) =>
  cy.fixture(fixturePath).then((fixture) => importExportViaAPI(fixture, appName, branchId));

const COMPLETE_FLOW = "gitSync/complete-flow";

const replaceIds = (exported, ids) =>
  JSON.parse(
    Object.entries(ids).reduce((text, [from, to]) => text.split(from).join(to), JSON.stringify(exported)),
  );

/**
 * Import the complete-flow fixture (cypress/fixtures/gitSync/complete-flow) onto a branch under
 * unique names, and put the app in its own folder. The app's module is imported with the app; the workflow is imported
 * first because app exports don't carry workflows.
 *
 * @tjType gitSyncSpec.importCompleteFlow
 * @tjBlock gitSync
 * @tjUsage importCompleteFlowViaAPI(branch, "mb1").then((flow) => flow.names.app)
 * @tjDom none - POST /api/v2/resources/import (workflow, then app) + folder
 * @returns {Cypress.Chainable<{appId, workflowId, coRel:{module, workflow}, names:{app, module, workflow, folder, dataSource}}>}
 */
export const importCompleteFlowViaAPI = (branch, suffix) => {
  const names = {
    app: `cf-app-${suffix}`,
    module: `cf-mod-${suffix}`,
    workflow: `cf-wf-${suffix}`,
    folder: `cf-folder-${suffix}`,
    dataSource: `cf-rest-${suffix}`,
  };
  const flow = { names };
  // The workflow and the app share one global data source: same fresh id and name in both imports.
  const dataSourceIds = {};

  return cy
    .fixture(`${COMPLETE_FLOW}/workflow.json`)
    .then((workflowExport) => {
      const wf = workflowExport.app[0].definition.appV2;
      const ds = wf.dataSources.find((d) => d.name === "cf-rest");
      Object.assign(dataSourceIds, { [ds.id]: crypto.randomUUID(), '"cf-rest"': `"${names.dataSource}"` });
      // The import keeps co_relation_id (git identity) and slug (= the fixture's id), so both must be fresh per import.
      flow.fixtureWorkflowCoRel = wf.co_relation_id;
      const fresh = replaceIds(workflowExport, {
        ...dataSourceIds,
        [wf.id]: crypto.randomUUID(),
        [wf.co_relation_id]: crypto.randomUUID(),
      });
      return importExportViaAPI(fresh, names.workflow, branch.id);
    })
    .then((workflowId) => {
      flow.workflowId = workflowId;
      return getAppOnBranchViaAPI(workflowId, branch.id);
    })
    .then((workflow) => cy.fixture(`${COMPLETE_FLOW}/app.json`).then((appExport) => ({ workflow, appExport })))
    .then(({ workflow, appExport }) => {
      const app = appExport.app[0].definition.appV2;
      const mod = app.modules[0].appV2;
      flow.coRel = { module: crypto.randomUUID(), workflow: workflow.co_relation_id };
      const fresh = replaceIds(appExport, {
        ...dataSourceIds,
        [app.id]: crypto.randomUUID(),
        [app.co_relation_id]: crypto.randomUUID(),
        [mod.id]: crypto.randomUUID(),
        [mod.co_relation_id]: flow.coRel.module,
        [flow.fixtureWorkflowCoRel]: workflow.co_relation_id,
      });
      fresh.app[0].definition.appV2.modules[0].appV2.name = names.module;
      return importExportViaAPI(fresh, names.app, branch.id);
    })
    .then((appId) => {
      flow.appId = appId;
      return cy.apiCreateFolder(names.folder);
    })
    .then((folder) => addAppToFolderViaAPI(folder.id, flow.appId, branch.id))
    .then(() => flow);
};

/**
 * Push everything the complete-flow import created on `branch`: the app (its module and
 * workflow are written with it the first time) and the workspace (data sources).
 *
 * @tjType gitSyncSpec.pushCompleteFlow
 * @tjBlock gitSync
 * @tjUsage pushCompleteFlowViaAPI(flow, branch)
 * @tjDom none - POST /api/app-git/gitpush + cy.apiPushWorkspaceBranch
 */
export const pushCompleteFlowViaAPI = (flow, branch, { singleBranch = false } = {}) =>
  getAppOnBranchViaAPI(flow.appId, branch.id)
    .then((app) =>
      pushAppViaAPI({
        appId: flow.appId,
        versionId: app.editing_version.id,
        appName: flow.names.app,
        branch,
        singleBranch,
        commitMessage: `feat: add ${flow.names.app}`,
      }),
    )
    .then(() =>
      cy.apiPushWorkspaceBranch({ branchId: branch.id, commitMessage: `feat: workspace ${flow.names.app}` }),
    );

/**
 * @tjType app.getOnBranch
 * @tjBlock gitSync
 * @tjUsage getAppOnBranchViaAPI(appId, branch.id).then((app) => app.editing_version.id)
 * @tjDom none - cy.apiGetBranchApp (GET /api/apps/:id?branch_id=)
 */
export const getAppOnBranchViaAPI = (appId, branchId) =>
  cy.apiGetBranchApp(appId, branchId).then((res) => res.body);

/**
 * Promote a saved version one environment at a time until it reaches production.
 *
 * @tjType app.promoteToProduction
 * @tjBlock gitSync
 * @tjUsage promoteToProductionViaAPI(appId, versionId, version.currentEnvironmentId, branch.id)
 * @tjDom none - cy.apiPromoteBranchAppVersion (PUT /api/v2/apps/:id/versions/:versionId/promote)
 */
export const promoteToProductionViaAPI = (appId, versionId, currentEnvironmentId, branchId, stepsLeft = 3) =>
  cy.apiPromoteBranchAppVersion(appId, versionId, currentEnvironmentId, branchId).then((res) => {
    const env = res.body.editorEnvironment;
    if (env?.name === "production") return env;
    expect(stepsLeft, `promote ${appId} reached production`).to.be.greaterThan(1);
    return promoteToProductionViaAPI(appId, versionId, env.id, branchId, stepsLeft - 1);
  });

/**
 * Release a saved (non-draft) version of an app on a branch. Yields the app's slug for the
 * released URL `/applications/<slug>`.
 *
 * @tjType app.releaseSavedVersion
 * @tjBlock gitSync
 * Pinned module and workflow versions must be released before the app that pins them.
 *
 * @tjUsage releaseSavedVersionViaAPI(appName, ctx.defaultBranch, "v1", "module").then((slug) => ...)
 * @tjDom none - cy.apiListBranchAppVersions + cy.apiReleaseAppVersion
 */
export const releaseSavedVersionViaAPI = (appName, branch, versionName, type = "front-end") =>
  listAppsOnBranchViaAPI(branch.id, type).then((apps) => {
    const app = apps.find((a) => a.name === appName);
    expect(app, `${appName} on ${branch.name}`).to.exist;
    return cy
      .apiListBranchAppVersions(app.id, branch.id)
      .then((res) => {
        const version = (res.body.versions || []).find((v) => v.name === versionName && v.status !== "DRAFT");
        expect(version, `saved ${versionName} of ${appName} on ${branch.name}`).to.exist;
        return cy.apiReleaseAppVersion(app.id, version.id, { failOnStatusCode: false }).then((res) => {
          // With multi-environment licensed, only a version promoted to production can be released.
          if (res.status !== 400 || !/promoted to production/.test(JSON.stringify(res.body))) return res;
          const envId = version.currentEnvironmentId ?? version.current_environment_id;
          expect(envId, `environment of ${appName} ${versionName}`).to.exist;
          return promoteToProductionViaAPI(app.id, version.id, envId, branch.id).then(() =>
            cy.apiReleaseAppVersion(app.id, version.id, { failOnStatusCode: false }),
          );
        });
      })
      .then((res) => {
        expect(res.status, `release ${appName} ${versionName}: ${JSON.stringify(res.body)}`).to.be.oneOf([200, 201]);
        return getAppOnBranchViaAPI(app.id, branch.id).then((body) => body.slug);
      });
  });

/**
 * @tjType app.listOnBranch
 * @tjBlock gitSync
 * @tjUsage listAppsOnBranchViaAPI(branch.id).then((apps) => apps.map((a) => a.name))
 * @tjDom none - cy.apiListBranchApps (GET /api/apps?type=&branch_id=)
 */
export const listAppsOnBranchViaAPI = (branchId, type = "front-end") =>
  cy.apiListBranchApps(branchId, type).then((res) => res.body?.apps || []);

/**
 * Rename an app on a branch the way the dashboard does: name + the current
 * editing version. App metadata is
 * branch-scoped, so `branch_id` is required in multi-branch mode. Without `editingVersionId` the server
 * renames the newest version row, which may not be the editing draft.
 *
 * @tjType app.attemptRename
 * @tjBlock gitSync
 * @tjUsage attemptRenameAppViaAPI(appId, "new-name", branch.id, versionId).then((res) => ...)
 * @tjDom none - cy.apiRenameBranchApp (PUT /api/apps/:id?branch_id=)
 */
export const attemptRenameAppViaAPI = (appId, name, branchId, editingVersionId) =>
  cy.apiRenameBranchApp(appId, name, branchId, editingVersionId, { failOnStatusCode: false });

/**
 * @tjType app.deleteOnBranch
 * @tjBlock gitSync
 * @tjUsage deleteAppOnBranchViaAPI(appId, branch.id)
 * @tjDom none - cy.apiDeleteBranchApp (DELETE /api/apps/:id?branch_id=)
 */
export const deleteAppOnBranchViaAPI = (appId, branchId) => cy.apiDeleteBranchApp(appId, branchId);

/**
 * POST an editor push without asserting. Body mirrors the app builder's commit
 *
 * @tjType app.attemptPush
 * @tjBlock gitSync
 * @tjUsage attemptPushAppViaAPI({ appId, versionId, appName, branch, commitMessage })
 * @tjDom none - cy.apiPushBranchApp (POST /api/app-git/gitpush/:appId/:versionId?branch_id=)
 * @param {{appId, versionId, appName, branch:{id,name}, commitMessage, singleBranch?:boolean}} p
 */
export const attemptPushAppViaAPI = (params) => cy.apiPushBranchApp(params, { failOnStatusCode: false });

/**
 * Push an app from the editor and wait for the commit on the remote branch.
 *
 * @tjType app.push
 * @tjBlock gitSync
 * @tjUsage pushAppViaAPI({ appId, versionId, appName, branch, commitMessage })
 * @tjDom none - POST /api/app-git/gitpush/:appId/:versionId
 */
export const pushAppViaAPI = (params) =>
  attemptPushAppViaAPI(params)
    .then((res) => {
      expect(res.status, `push ${params.appName}: ${JSON.stringify(res.body)}`).to.be.oneOf([200, 201, 204]);
    })
    .then(() => waitForCommitMessageViaAPI(params.branch.name, params.commitMessage));

/**
 * Seed an app on a feature branch and push it. Yields ids for the case.
 *
 * @tjType app.seedPushed
 * @tjBlock gitSync
 * @tjUsage seedPushedAppViaAPI({ branch, appName }).then(({ appId, versionId }) => ...)
 * @tjDom none - create/import app + editor push
 * @param {{branch:{id,name}, appName:string, fixture?:string, commitMessage?:string}} p
 */
export const seedPushedAppViaAPI = ({ branch, appName, fixture, commitMessage = `feat: add ${appName}` }) => {
  const created = fixture
    ? importFixtureAppViaAPI(fixture, appName, branch.id)
    : createAppOnBranchViaAPI(appName, branch.id).then((app) => app.id);

  return created.then((appId) =>
    getAppOnBranchViaAPI(appId, branch.id).then((app) => {
      const versionId = app.editing_version?.id;
      expect(versionId, `editing version of ${appName}`).to.be.a("string");
      return pushAppViaAPI({ appId, versionId, appName, branch, commitMessage }).then(() => ({
        appId,
        versionId,
        coRelationId: app.co_relation_id,
      }));
    }),
  );
};

/**
 * Global data source on a branch, read for one environment: options are
 * `{ <key>: { value, encrypted, credential_id? } }`.
 *
 * @tjType dataSource.getOnBranch
 * @tjBlock gitSync
 * @tjUsage getDataSourceOnBranchViaAPI("restapi", branch.id, "staging").then((ds) => ds.options.url.value)
 * @tjDom none - cy.apiListBranchDataSources + cy.apiGetBranchDataSourceOptions
 */
export const getDataSourceOnBranchViaAPI = (name, branchId, envName) =>
  cy.apiGetEnvironments().then((environments) => {
    const env = environments.find((e) => e.name === envName);
    expect(env, `environment ${envName}`).to.exist;
    return cy
      .apiListBranchDataSources(branchId)
      .then((res) => {
        const ds = (res.body?.data_sources || []).find((d) => d.name === name);
        expect(ds, `data source ${name} on branch`).to.exist;
        return cy.apiGetBranchDataSourceOptions(ds.id, env.id, branchId);
      })
      .then((res) => ({ ...res.body, environmentId: env.id }));
  });

/**
 * Change option values of a data source for one environment on a branch, the way the
 * data source form saves: every current option is sent back (encrypted values left
 * empty keep their stored credential).
 *
 * @tjType dataSource.updateOnBranch
 * @tjBlock gitSync
 * @tjUsage updateDataSourceOnBranchViaAPI({ name: "restapi", branchId, envName: "staging", values: { url: "https://x" } })
 * @tjDom none - cy.apiUpdateBranchDataSource (PUT /api/data-sources/:id?environment_id=&branch_id=)
 */
export const updateDataSourceOnBranchViaAPI = ({ name, branchId, envName, values }) =>
  getDataSourceOnBranchViaAPI(name, branchId, envName).then((ds) => {
    const options = Object.entries({ ...ds.options, ...values }).map(([key, opt]) =>
      key in values
        ? { key, value: values[key], encrypted: !!ds.options?.[key]?.encrypted }
        : { key, value: opt?.encrypted ? "" : opt?.value, encrypted: !!opt?.encrypted },
    );
    return cy.apiUpdateBranchDataSource({
      dataSourceId: ds.id,
      environmentId: ds.environmentId,
      branchId,
      name,
      options,
      label: `update ${name} (${envName})`,
    });
  });

/**
 * PR `featureBranch` into the spec's base branch, merge it, switch to the
 * default branch and pull until ToolJet is on the merged head.
 *
 * @tjType gitSyncSpec.mergeToDefault
 * @tjBlock gitSync
 * @tjUsage mergeToDefaultAndPullViaAPI(ctx, feature)
 * @tjDom none - GitHub PR + PUT activate + POST pull
 */
export const mergeToDefaultAndPullViaAPI = (ctx, featureBranch) =>
  mergeBranchViaAPI(featureBranch.name, ctx.baseBranch)
    .then(() => switchBranchViaAPI(ctx.defaultBranch.id))
    .then(() => pullWorkspaceViaAPI(ctx.defaultBranch));
