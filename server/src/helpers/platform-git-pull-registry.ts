/**
 * Service registry for PlatformGitPullService.
 *
 * Avoids circular dependency: AppsModule → ImportExportResourcesModule → AppsModule.
 * The EE PlatformGitPullService registers itself on init; AppsService reads it here.
 */

import { BadRequestException } from '@nestjs/common';

/**
 * Error thrown by hydrateStubApp. `gitPhase` marks failures that happened while talking
 * to GitHub (auth or a remote git command). Those messages can echo the authenticated
 * clone URL — which embeds the installation token — so callers MUST NOT forward the raw
 * message to clients; surface a generic 'GitHub error' instead. When false, the failure
 * is local import/DB work and the (token-free) message is safe to forward.
 *
 * Extends BadRequestException so existing callers keep the 400 HTTP semantics they had
 * when hydrateStubApp threw a plain BadRequestException.
 */
export class HydrationError extends BadRequestException {
  constructor(
    message: string,
    readonly gitPhase: boolean
  ) {
    super(message);
  }
}

/**
 * Strip embedded credentials (e.g. `https://x-access-token:<token>@host/...`) from a
 * message before returning it to a client. Defense-in-depth for the local-phase path in
 * case a URL carrying a token ever leaks into a non-git error.
 */
export function scrubGitCredentials(message: string): string {
  return (message ?? '').replace(/(\bhttps?:\/\/)[^/@\s]+@/gi, '$1');
}

/**
 * What opening a real draft did about the workspace pull commit: pulled it (`app`), or kept it
 * because it is behind that commit but edited since its last push (`skippedForUncommittedChanges`,
 * the commit it was not pulled to).
 */
export interface OpenPullResult {
  app?: any;
  skippedForUncommittedChanges?: { sha: string; message: string | null };
}

export interface IPlatformGitPullService {
  hydrateStubApp(stubApp: any, user: any, branchId?: string, tagSha?: string, tagName?: string): Promise<any>;
  /**
   * Brings the ToolJet Database tables an app, module or workflow needs from the checkout onto the branch.
   * `legacyIds` are the tables the caller still has to import from the resource's own files.
   */
  pullTablesForApp(
    organizationId: string,
    branchId: string,
    repoPath: string,
    resource: { type: string; coRelationId: string },
    mode: 'update' | 'addOnly'
  ): Promise<{ reported: unknown[]; legacyIds: Set<string>; broughtTables: boolean }>;
  /**
   * Run `fn` with every hydration inside it pinned to the branch's workspace pull commit,
   * instead of the branch HEAD. Runs `fn` unpinned when no workspace pull has been recorded.
   */
  runPinnedToWorkspacePull<T>(organizationId: string, branchId: string, fn: () => Promise<T>): Promise<T>;
  /**
   * Opening a real (non-stub) draft inside runPinnedToWorkspacePull: pull it at the workspace
   * pull commit when it is behind that commit. Returns the refreshed app; or, when the draft is
   * behind but edited since its last push, the commit it was not pulled to; or null when the
   * draft is kept as it is (already there, ahead, or no pin).
   */
  pullDraftIfBehindWorkspacePull(app: any, user: any, branchId: string): Promise<OpenPullResult | null>;
  /**
   * Last path segment of an `appPath` like `apps/folder/my-app` → `my-app`, or
   * `modules/my-module` → `my-module`. Used by callers that need to resolve a
   * module/app name from moduleMeta/appMeta entries.
   */
  extractAppNameFromPath(appPath: string): string;
  /**
   * Given a parent app already materialised for a branch, look up every
   * ModuleViewer component's moduleAppId.value and hydrate any module that
   * still has a stub version on that branch. Use after workspace-level pulls
   * where the parent app itself was not re-hydrated (so the parent's normal
   * cascade in hydrateStubApp did not run).
   */
  hydrateStaleReferencedModules(parentApp: any, user: any, branchId: string): Promise<void>;
  /**
   * Workflow twin of hydrateStaleReferencedModules. Parent may be any app type — modules and
   * workflows can both embed a workflow.
   */
  hydrateStaleReferencedWorkflows(parentApp: any, user: any, branchId: string): Promise<void>;
  /**
   * Create + hydrate every workflow referenced by `resourceJson.appV2.dataQueries`, including
   * ones this workspace has never pulled. `resourceJson` must carry `appV2` at the top level.
   */
  hydrateReferencedWorkflowStubs(
    resourceJson: any,
    user: any,
    branchId: string,
    organizationId: string,
    repoPath: string,
    parentTagSha?: string,
    installationToken?: string
  ): Promise<void>;
  /**
   * Create stub module rows + branch-specific AppVersion rows for every module
   * listed in the repo's `.meta/moduleMeta.json`. Used by the single-app git
   * import flow so ModuleViewer components in the imported app have valid
   * co_relation_id targets in this workspace.
   *
   * `coRelationIdFilter` (optional): only process meta entries whose keys are in
   * this set. Used by single-app imports to avoid pulling unrelated modules.
   */
  pullModules(
    user: any,
    repoPath: string,
    organizationId: string,
    branchId: string,
    force?: boolean,
    coRelationIdFilter?: Set<string>
  ): Promise<{
    imported: number;
    skipped: number;
    stale: number;
    outdated: number;
    errors?: number;
    firstErrorMessage?: string | null;
  }>;
}

let _pullService: IPlatformGitPullService | null = null;

export function registerPlatformGitPullService(service: IPlatformGitPullService): void {
  _pullService = service;
}

export function getPlatformGitPullService(): IPlatformGitPullService | null {
  return _pullService;
}
