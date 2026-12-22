import { App } from '@entities/app.entity';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotAcceptableException,
  NotFoundException,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { APP_TYPES } from '@modules/apps/constants';
import { VersionRepository } from './repository';
import { AppVersion, AppVersionStatus, AppVersionType } from '@entities/app_version.entity';
import { DraftVersionDto, PromoteVersionDto, VersionCreateDto } from './dto';
import { User } from '@entities/user.entity';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { EntityManager, MoreThan } from 'typeorm';
import { dbTransactionWrap } from '@helpers/database.helper';
import { assertVariableDefinitionMap } from '@helpers/variable-definition-map.helper';
import { WorkflowSchedule } from '@entities/workflow_schedule.entity';
import { VersionsCreateService } from './services/create.service';
import { serializeDataQueries } from '@modules/data-queries/serialization.helper';
import { PageService } from '@modules/apps/services/page.service';
import { EventsService } from '@modules/apps/services/event.service';
import { AppsUtilService } from '@modules/apps/util.service';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { VIEWER_LICENSE_FIELDS } from '@modules/apps/app-data-revision';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { OrganizationThemesUtilService } from '@modules/organization-themes/util.service';
import { AppVersionUpdateDto } from '@dto/app-version-update.dto';
import { VersionUtilService, promotableTablesPayload } from './util.service';
import { listModuleVersions, resolveModuleRef } from './module-ref.util';
import { DRAFT_SENTINEL } from './ref-sentinels';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { AppEnvironment } from '@entities/app_environments.entity';
import {
  IVersionService,
  VersionCreateContext,
  VersionUpdateContext,
  VersionSettingsUpdateContext,
} from './interfaces/IService';
import { RequestContext } from '@modules/request-context/service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { MODULE_VERSION_AUDIT_KEYS } from '@modules/modules/constants';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppHistoryUtilService } from '@modules/app-history/util.service';
import { OrganizationGitSyncRepository } from '@modules/git-sync/repository';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { LibraryPin, versionHasLibraryQueries } from '@modules/data-queries/library/library-query.util';
import { CodeModeSourceService } from '@modules/code-mode-source/service';
import { draftVersionName } from './helpers/draft-version-name.helper';
import { camelizeEditingVersion } from './helpers/camelize-editing-version.helper';
import { UserAppVersionStateRepository } from '@modules/apps/repositories/user-app-version-state.repository';

@Injectable()
export class VersionService implements IVersionService {
  // Property injection, so the enterprise subclass's constructor stays as it is. Hooks around a version update.
  @Optional() @Inject(CodeModeSourceService) protected readonly codeModeSourceService?: CodeModeSourceService;

  constructor(
    protected readonly versionRepository: VersionRepository,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly createVersionService: VersionsCreateService,
    protected readonly pageService: PageService,
    protected readonly eventsService: EventsService,
    protected readonly appUtilService: AppsUtilService,
    protected readonly licenseTermsService: LicenseTermsService,
    protected readonly organizationThemesUtilService: OrganizationThemesUtilService,
    protected readonly versionsUtilService: VersionUtilService,
    protected readonly eventEmitter: EventEmitter2,
    protected readonly appHistoryUtilService: AppHistoryUtilService,
    protected readonly organizationGitRepository: OrganizationGitSyncRepository,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    protected readonly userAppVersionStateRepository: UserAppVersionStateRepository
  ) {}

  /**
   * Hook called before version creation - override in EE to capture state for history
   */
  protected async beforeVersionCreate(
    app: App,
    user: User,
    versionCreateDto: VersionCreateDto
  ): Promise<VersionCreateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after version creation - override in EE to queue history
   */
  protected async afterVersionCreate(
    context: VersionCreateContext | null,
    createdVersion: any,
    app: App,
    user: User
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before version update - override in EE to capture state for history
   */
  protected async beforeVersionUpdate(
    app: App,
    user: User,
    appVersionUpdateDto: AppVersionUpdateDto
  ): Promise<VersionUpdateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after version update - override in EE to queue history
   */
  protected async afterVersionUpdate(
    context: VersionUpdateContext | null,
    app: App,
    user: User,
    appVersionUpdateDto: AppVersionUpdateDto,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before version settings update - override in EE to capture state for history
   */
  protected async beforeVersionSettingsUpdate(
    app: App,
    user: User,
    appVersionUpdateDto: AppVersionUpdateDto
  ): Promise<VersionSettingsUpdateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after version settings update - override in EE to queue history
   */
  protected async afterVersionSettingsUpdate(
    context: VersionSettingsUpdateContext | null,
    app: App,
    user: User,
    appVersionUpdateDto: AppVersionUpdateDto,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /** Enterprise editions also check review and security policy before the first release write. */
  async checkReleasePolicies(_app: App, _version: AppVersion, _promotionCount: number): Promise<void> {}

  // Every branch's rows, the current branch's first, for a read-only comparison between branches. A branch pulled but
  // not opened yet has only a placeholder (`isStub`); it is listed last, for the compare view to fill from git when
  // picked (POST /workspace-branches/ensure-draft).
  private async getVersionsOfEveryBranch(appId: string, currentBranchId?: string): Promise<AppVersion[]> {
    const rows = [
      ...(await this.versionRepository.getVersionsInApp(appId)),
      ...(await this.versionRepository.getStubsInApp(appId)),
    ];
    if (!currentBranchId) return rows;
    return [
      ...rows.filter((v) => v.branchId === currentBranchId),
      ...rows.filter((v) => v.branchId !== currentBranchId),
    ];
  }

  async getAllVersions(
    app: App,
    branchId?: string,
    includeDefaultBranchVersions = false,
    includeAllBranchVersions = false
  ): Promise<{ versions: Array<AppVersion> }> {
    const effectiveBranchId = branchId;
    const details = await this.gitSyncConfigsUtilService.getDetails(app.organizationId);
    const gitEnabled = details.isEnabled;
    const defaultBranchId = details.options.defaultBranch?.id ?? null;
    let result =
      app.type === APP_TYPES.MODULE
        ? await listModuleVersions(this.versionRepository.manager, app, branchId, defaultBranchId)
        : includeAllBranchVersions
          ? await this.getVersionsOfEveryBranch(app.id, effectiveBranchId)
          : await this.versionRepository.getVersionsInApp(app.id, effectiveBranchId);

    // The fetch above is already branch-scoped, so skipping the filter below is not enough to
    // surface default-branch rows — fetch them explicitly. Appended, so `result[0]` stays the
    // current editing version. Modules already span branches via listModuleVersions.
    if (
      includeDefaultBranchVersions &&
      app.type !== APP_TYPES.MODULE &&
      effectiveBranchId &&
      defaultBranchId &&
      effectiveBranchId !== defaultBranchId
    ) {
      const defaultBranchRows = await this.versionRepository.getVersionsInApp(app.id, defaultBranchId);
      const seen = new Set(result.map((v) => v.id));
      result = [...result, ...defaultBranchRows.filter((v) => !seen.has(v.id))];
    }

    // On non-default branches, only show the branch's own version(s).
    // Saved versions (VERSION-type) are only relevant on the default branch — but
    // NOT for modules: listModuleVersions intentionally returns saved versions on
    // all branches so the ModuleViewer inspector can detect pinned states and avoid
    // showing "Current branch" when the pin is valid.
    if (
      effectiveBranchId &&
      app.type !== APP_TYPES.MODULE &&
      !includeDefaultBranchVersions &&
      !includeAllBranchVersions
    ) {
      const branch = await this.versionRepository.manager.findOne(WorkspaceBranch, {
        where: { id: effectiveBranchId },
        select: ['id', 'isDefault'],
      });
      if (branch && !branch.isDefault) {
        result = result.filter((v) => v.versionType === AppVersionType.BRANCH);
      }
    }

    // For branch-type versions, the `name` column holds a UUID used as an internal
    // unique key. Replace it with the human-readable branch name from WorkspaceBranch
    // so all consumers (export dialog, globals.appVersion.name, etc.) display correctly.
    for (const version of result) {
      if (version.versionType === AppVersionType.BRANCH && version.branch?.name) {
        version.displayName = version.branch.name;
      }
    }

    // Git-sync on: once a synced (gitsync-origin) DRAFT exists, hide the non-synced
    // DRAFT versions — those are locally-created drafts not yet pushed to git. Synced
    // drafts and all non-DRAFT (published) versions are kept. Git-off: unchanged.
    if (gitEnabled && result?.length) {
      const hasSyncedDraft = result.some((v) => v.status === AppVersionStatus.DRAFT && v.isSynced);
      if (hasSyncedDraft) {
        result = result.filter((v) => v.status !== AppVersionStatus.DRAFT || v.isSynced);
      }
    }

    if (result?.length && !includeAllBranchVersions) {
      result[0].isCurrentEditingVersion = true;
    }
    return { versions: result };
  }

  async createVersion(app: App, user: User, versionCreateDto: VersionCreateDto) {
    const context = await this.beforeVersionCreate(app, user, versionCreateDto);
    let result;
    // Git single-branch keeps exactly one draft on the default branch. When the caller opts to
    // replace (the "Replace with new draft" action), atomically swap the existing draft for a fresh
    // one cloned from versionFromId instead of tripping the single-draft guard. Only applies to git
    // single-branch (git-off allows many drafts; multi-branch patches via feature branches).
    if (versionCreateDto.replace) {
      const details = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
      if (details.isEnabled && !details.isMultiBranchingEnabled) {
        result = await this.versionsUtilService.replaceDraftVersion(app, user, versionCreateDto);
      }
    }
    if (!result) {
      result = await this.versionsUtilService.createVersion(app, user, versionCreateDto);
    }
    await this.afterVersionCreate(context, result, app, user);
    return result;
  }

  // HTTP entry point for version creation. createVersion() stays the synchronous primitive used by
  // other flows (draft creation, the background worker).
  async createOrEnqueueVersion(
    app: App,
    user: User,
    versionCreateDto: VersionCreateDto
  ): Promise<{ enqueued: boolean } & Record<string, unknown>> {
    if (await this.shouldRunInBackground(app, user, versionCreateDto)) {
      await this.versionsUtilService.validateVersionCreate(app, user, versionCreateDto);
      await this.enqueueCreateVersion(app, user, versionCreateDto);
      return { enqueued: true };
    }
    const version = await this.createVersion(app, user, versionCreateDto);
    return { enqueued: false, ...version };
  }

  protected async shouldRunInBackground(_app: App, _user: User, _dto: VersionCreateDto): Promise<boolean> {
    return false;
  }

  protected async enqueueCreateVersion(_app: App, _user: User, _dto: VersionCreateDto): Promise<void> {
    throw new NotImplementedException();
  }

  async deleteVersion(app: App, user: User, manager?: EntityManager): Promise<void> {
    const versionToDelete = app.appVersions[0];
    const scheduleIds =
      app.type === APP_TYPES.WORKFLOW
        ? await dbTransactionWrap(
            (m: EntityManager) =>
              m
                .find(WorkflowSchedule, { where: { workflowId: versionToDelete.id }, select: ['id'] })
                .then((schedules) => schedules.map(({ id }) => id)),
            manager
          )
        : [];
    await this.versionsUtilService.deleteVersion(app, user, manager);
    if (scheduleIds.length) {
      this.eventEmitter.emit('app.deleted', { appId: app.id, scheduleIds });
    }
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: app.id,
      resourceName: app.name,
      ...(app.type === 'module' && { actionType: MODULE_VERSION_AUDIT_KEYS.DELETE }),
      metadata: {
        data: {
          versionId: versionToDelete.id,
          deletedAppVersionName: versionToDelete.name,
        },
      },
    });
  }

  // License terms the released-app cache key depends on (see getAppDataRevision).
  getViewerLicenseTerms(organizationId: string): Promise<unknown> {
    return this.licenseTermsService.getLicenseTerms(VIEWER_LICENSE_FIELDS, organizationId);
  }

  // ValidAppGuard ignores versionId when the URL names the app by slug, so tie the version to this workspace's app
  // here: another workspace's version must not leak its query names.
  async getLibraryPins(app: App, versionId: string, user: User): Promise<{ pins: LibraryPin[] }> {
    const owned =
      app.organizationId === user.organizationId &&
      isUUID(versionId) &&
      (await this.versionRepository.exists({ where: { id: versionId, appId: app.id } }));
    if (!owned) throw new NotFoundException('App version not found');
    if (!(await versionHasLibraryQueries(this.versionRepository.manager, versionId))) return { pins: [] };
    const pins = await this.appUtilService.getLibraryPinsForAppVersion(
      versionId,
      user.organizationId,
      this.versionRepository.manager
    );
    return { pins };
  }

  async getVersion(app: App, user: User, mode?: string, options?: { persistActive?: boolean }): Promise<any> {
    const prepareResponse = async (app: App, versionId: string) => {
      let appVersion,
        updatedVersionId = versionId;
      if (updatedVersionId) {
        appVersion = await this.versionRepository.findVersion(updatedVersionId);
      } else {
        appVersion = await this.versionRepository.findVersionsFromApp(app);
        appVersion = appVersion[0];
        updatedVersionId = appVersion.id;
      }

      const pagesForVersion = await this.pageService.findPagesForVersion(updatedVersionId);
      const eventsForVersion = await this.eventsService.findEventsForVersion(updatedVersionId);

      /*
        Data-query contains `options` which are a free-form, mixed-case blob (snake_case alongside camelCase keys).
        Pull dataQueries out and serialize them separately, before the clone below — `camelizeKeys` recurses
        deeply and would silently break queries if they stayed on the version object. Excluding dataQueries
        from the clone also skips serializing the (already-decoded) plugin manifest/icon blobs findVersion
        eagerly loads onto appVersion — they'd just be dropped again a few lines down, so there's no reason
        to pay JSON.stringify/parse cost on them. serializeDataQueries doesn't mutate its input, so this is
        safe to do straight off the entity before cloning.
      */
      const serializedDataQueries = serializeDataQueries(appVersion.dataQueries);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { dataQueries: _dataQueries, ...appVersionWithoutDataQueries } = appVersion;
      const appCurrentEditingVersion = JSON.parse(JSON.stringify(appVersionWithoutDataQueries));

      let shouldFreezeEditor = false;
      if (appCurrentEditingVersion) {
        const hasMultiEnvLicense = await this.licenseTermsService.getLicenseTerms(
          LICENSE_FIELD.MULTI_ENVIRONMENT,
          app.organizationId
        );
        if (hasMultiEnvLicense) {
          const currentEnvironment = await this.appEnvironmentUtilService.get(
            user.organizationId,
            appCurrentEditingVersion['currentEnvironmentId']
          );
          shouldFreezeEditor = currentEnvironment.priority > 1;
        } else {
          const developmentEnv = await this.appEnvironmentUtilService.getByPriority(user.organizationId);
          appCurrentEditingVersion['currentEnvironmentId'] = developmentEnv.id;
        }
      }

      delete appCurrentEditingVersion['app'];

      // Non-workflow apps have name/slug/icon/isPublic on app_versions, not apps.* — hydrate
      // them onto the in-memory App entity from the canonical version (BRANCH-type on the
      // version's branch for git-sync, any version row for non-git-sync) before serializing.
      await this.appUtilService.overlayAppMetadata(app, appVersion?.branchId);

      const appData = {
        ...app,
      };

      delete appData['editingVersion'];

      const editingVersion = camelizeEditingVersion(appCurrentEditingVersion);

      // For branch-type versions, expose the human-readable branch name so
      // globals.appVersion.name resolves correctly on the frontend.
      if (appVersion?.versionType === AppVersionType.BRANCH && appVersion.branch?.name) {
        editingVersion['displayName'] = appVersion.branch.name;
      }

      // Inject app theme
      const appTheme = await this.organizationThemesUtilService.getTheme(
        user.organizationId,
        editingVersion?.globalSettings?.theme?.id
      );
      if (appVersion?.status === AppVersionStatus.PUBLISHED) {
        shouldFreezeEditor = true;
      }
      // null globalSettings on branch DRAFT/legacy versions — guard before theme assignment
      if (editingVersion['globalSettings']) {
        editingVersion['globalSettings']['theme'] = appTheme;
      } else {
        editingVersion['globalSettings'] = { theme: appTheme };
      }

      // Strip JS libraries from globalSettings when the org's license doesn't include
      // the feature — the FE loads whatever arrives here, so the gate lives on the BE.
      const hasJsLibrariesAccess = await this.licenseTermsService.getLicenseTerms(
        LICENSE_FIELD.APP_JS_LIBRARIES,
        app.organizationId
      );
      if (!hasJsLibrariesAccess) {
        delete editingVersion['globalSettings']['libraries'];
        delete editingVersion['globalSettings']['preloadedScript'];
      }

      return {
        ...appData,
        editing_version: editingVersion,
        data_queries: serializedDataQueries,
        pages: this.appUtilService.mergeDefaultComponentData(pagesForVersion),
        events: eventsForVersion,
        should_freeze_editor: shouldFreezeEditor,
      };
    };

    const response = await prepareResponse(app, app.appVersions?.[0]?.id);
    if (options?.persistActive !== false)
      this.persistActiveVersion(user, app, response.editing_version as { id?: string; versionType?: string });
    const modules = await this.appUtilService.fetchModules(app, false, app.appVersions?.[0]?.id);

    response['modules'] = await Promise.all(
      modules.map((module) => prepareResponse(module, module.editingVersion?.id))
    );

    // Top-level linkedApps map: covers main app + every module
    // Helps frontend to resolve go-to-app link for any correlationId referenced
    const allPages = [...response['pages'], ...response['modules'].flatMap((m) => m.pages ?? [])];
    const allEvents = [...response['events'], ...response['modules'].flatMap((m) => m.events ?? [])];
    response['linkedApps'] = await this.appUtilService.collectLinkedAppsForResponse(
      allPages,
      allEvents,
      app.organizationId,
      app.appVersions?.[0]?.branchId
    );

    return response;
  }

  // Fire-and-forget. Only for a real version-only row -- a feature-branch draft (BRANCH type)
  // has no version dimension to remember, and getVersion is also called once per embedded
  // module, whose version is resolved by ModuleViewer pinning, not personal browsing state.
  protected persistActiveVersion(user: User, app: App, editingVersion?: { id?: string; versionType?: string }): void {
    if (!editingVersion?.id || editingVersion.versionType === AppVersionType.BRANCH) return;
    void this.userAppVersionStateRepository
      .upsertLastActiveVersion(user.id, app.id, editingVersion.id)
      .catch((err) => console.error('Failed to persist last-active version:', err));
  }

  async getVersionByStableIds(
    coRelationId: string,
    moduleReferenceId: string | undefined,
    user: User,
    mode?: string,
    branchId?: string,
    releasedOnly = false
  ): Promise<any> {
    // co_relation_id is only unique per-org — multiple orgs can share one after a git-origin clone.
    const moduleApp = await this.versionRepository.manager.findOne(App, {
      where: { co_relation_id: coRelationId, type: APP_TYPES.MODULE, organizationId: user.organizationId },
      order: { createdAt: 'ASC' },
    });
    if (!moduleApp) {
      throw new NotFoundException('Module not found');
    }

    const gitDetails = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
    // The released-app viewer runs a module's queries only for its released version (the data-queries viewer
    // authorization). So a parent with no pin ("latest", or the default-branch draft) loads that version too;
    // it would otherwise load the newest one, which can be an unreleased draft whose queries the viewer refuses.
    // An explicit pin, and a module that was never released, resolve as before.
    const unpinned = !moduleReferenceId || moduleReferenceId === DRAFT_SENTINEL;
    const releasedVersion =
      releasedOnly && unpinned && moduleApp.currentVersionId
        ? await this.versionRepository.manager.findOne(AppVersion, {
            where: { id: moduleApp.currentVersionId, appId: moduleApp.id, isStub: false },
          })
        : null;
    const version =
      releasedVersion ??
      (await resolveModuleRef(
        this.versionRepository.manager,
        moduleApp,
        moduleReferenceId,
        branchId,
        user.organizationId,
        gitDetails.isEnabled
      ));
    if (!version) {
      // NotFoundException (not findOneOrFail) so drift surfaces as 404, not 500.
      throw new NotFoundException('Module version not found');
    }
    moduleApp.appVersions = [version];
    // An embedded module's version is the host's pin, not the user's own browsing state.
    return this.getVersion(moduleApp, user, mode, { persistActive: false });
  }

  async update(app: App, user: User, appVersionUpdateDto: AppVersionUpdateDto) {
    const context = await this.beforeVersionUpdate(app, user, appVersionUpdateDto);
    const hookState = await this.codeModeSourceService?.beforeVersionUpdate(app, user, appVersionUpdateDto);

    const appVersion = await dbTransactionWrap(async (manager: EntityManager) => {
      const appVersion = await this.versionRepository.findById(app.appVersions[0].id, app.id, undefined, manager);

      // Saving a version from a feature-branch draft: the branch row must stay a
      // DRAFT (chk_app_versions_branch_type_implies_draft_branched), so "publish"
      // here clones its content into a new VERSION-type row instead of flipping
      // the branch row itself. The branch's own draft is left untouched.
      if (
        appVersion.versionType === AppVersionType.BRANCH &&
        appVersionUpdateDto?.status === AppVersionStatus.PUBLISHED
      ) {
        if (app.type !== 'module') {
          await this.versionsUtilService.checkDraftModulesInApp(appVersion.id, user.organizationId, manager);
          await this.versionsUtilService.checkDraftWorkflowsInApp(appVersion.id, user.organizationId, manager);
        }
        return this.versionsUtilService.createPublishedVersionFromBranchDraft(
          app,
          user,
          {
            versionName: appVersionUpdateDto.name,
            versionFromId: appVersion.id,
            versionDescription: appVersionUpdateDto.description,
            environmentId: undefined,
          },
          manager
        );
      }

      if (appVersionUpdateDto?.status === AppVersionStatus.PUBLISHED && app.type !== 'module') {
        await this.versionsUtilService.checkDraftModulesInApp(appVersion.id, user.organizationId, manager);
        await this.versionsUtilService.checkDraftWorkflowsInApp(appVersion.id, user.organizationId, manager);
      }

      if (appVersion.status !== AppVersionStatus.DRAFT) {
        const nameChanging = appVersionUpdateDto.name && appVersionUpdateDto.name !== appVersion.name;
        const descChanging =
          appVersionUpdateDto.description !== undefined && appVersionUpdateDto.description !== appVersion.description;
        if (nameChanging || descChanging) {
          throw new BadRequestException('Cannot edit name or description of a saved version.');
        }
      }

      await this.versionsUtilService.updateVersion(appVersion, appVersionUpdateDto, manager);

      return appVersion;
    });

    if (app.type === 'workflow') {
      await this.appUtilService.updateWorflowVersion(appVersion, appVersionUpdateDto, app);
    } else if (
      appVersion.name !== appVersionUpdateDto.name &&
      appVersionUpdateDto.status !== AppVersionStatus.PUBLISHED
    ) {
      const versionRenameDto = {
        user: user,
        appVersion: appVersion,
        appId: app.id,
        appVersionUpdateDto: appVersionUpdateDto,
        organizationId: user?.organizationId,
      };
      await this.eventEmitter.emit('version-rename-commit', versionRenameDto);
    }

    if (hookState) this.codeModeSourceService.afterVersionUpdate(app, user, appVersion.id, hookState);

    const operationTimestamp = Date.now();
    this.afterVersionUpdate(context, app, user, appVersionUpdateDto, user.id, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterVersionUpdate failed:', err.message)
    );

    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: app.id,
      resourceName: app.name,
      ...(app.type === 'module' && { actionType: MODULE_VERSION_AUDIT_KEYS.SAVE }),
      metadata: { data: { updatedAppVersionName: appVersionUpdateDto.name, version: app.appVersions[0] } },
    });
    return;
  }

  async updateSettings(app: App, user: User, appVersionUpdateDto: AppVersionUpdateDto) {
    assertVariableDefinitionMap(appVersionUpdateDto?.globalSettings?.variables, 'globalSettings.variables');
    const context = await this.beforeVersionSettingsUpdate(app, user, appVersionUpdateDto);

    const appVersion = await this.versionRepository.findById(app.appVersions[0].id, app.id);

    await this.versionsUtilService.updateVersion(appVersion, appVersionUpdateDto);

    const settingsOperationTimestamp = Date.now();
    this.afterVersionSettingsUpdate(context, app, user, appVersionUpdateDto, user.id, settingsOperationTimestamp).catch(
      (err) => console.error('[AppHistory] Fire-and-forget afterVersionSettingsUpdate failed:', err.message)
    );

    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: app.id,
      resourceName: app.name,
      metadata: { data: { updatedGlobalSettings: appVersion } },
    });
    return;
  }

  // Read-only: the ToolJet Database tables the version uses that the next environment does not have yet,
  // so the promote dialog can offer to promote them before the first click.
  async missingTablesForPromote(app: App, user: User) {
    const version = app.appVersions[0];
    return dbTransactionWrap(async (manager: EntityManager) => {
      const currentEnvironment = await manager.findOne(AppEnvironment, { where: { id: version.currentEnvironmentId } });
      const nextEnvironment =
        currentEnvironment &&
        (await manager.findOne(AppEnvironment, {
          where: { priority: MoreThan(currentEnvironment.priority), organizationId: user.organizationId },
          order: { priority: 'ASC' },
        }));
      if (!nextEnvironment) return { tables: [] };
      const { promotable } = await this.versionsUtilService.findTablesMissingInEnvironment(
        app.id,
        version.id,
        nextEnvironment.id,
        currentEnvironment.id,
        user.organizationId,
        manager
      );
      return {
        target_environment: { id: nextEnvironment.id, name: nextEnvironment.name },
        tables: promotableTablesPayload(promotable),
      };
    });
  }

  promoteVersion(app: App, user: User, promoteVersionDto: PromoteVersionDto) {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const { currentEnvironmentId } = promoteVersionDto;
      const editableParams = {};
      //check if the user is trying to promote the environment & raise an error if the currentEnvironmentId is not correct
      if (currentEnvironmentId) {
        const version = app.appVersions[0];
        let currentEnvironment: AppEnvironment;

        if (currentEnvironmentId) {
          currentEnvironment = await AppEnvironment.findOne({
            where: { id: version.currentEnvironmentId },
          });
        }

        if (!(await this.licenseTermsService.getLicenseTerms(LICENSE_FIELD.MULTI_ENVIRONMENT, user.organizationId))) {
          throw new BadRequestException('You do not have permissions to perform this action');
        }
        if (version?.status === AppVersionStatus.DRAFT) {
          throw new BadRequestException(
            'You cannot promote a draft version. \nPlease save the version before promoting.'
          );
        }

        if (version.currentEnvironmentId !== currentEnvironmentId) {
          throw new NotAcceptableException();
        }

        const nextEnvironment = await AppEnvironment.findOneOrFail({
          where: {
            priority: MoreThan(currentEnvironment.priority),
            organizationId: user.organizationId,
          },
          order: { priority: 'ASC' },
        });
        editableParams['currentEnvironmentId'] = nextEnvironment.id;

        if (version.promotedFrom) {
          /* 
        should make this field null. 
        otherwise unreleased versions will demote back to promoted_from when the user go back to base plan again. 
        (this query will only run one time after the user buys a paid plan)
        */
          editableParams['promotedFrom'] = null;
        }

        editableParams['updatedAt'] = new Date();
        await this.versionRepository.update(version.id, editableParams);
        const environments = await this.appEnvironmentUtilService.getAll(user.organizationId, app.id, manager);

        //APP_PROMOTE audit
        RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
          userId: user.id,
          organizationId: user.organizationId,
          resourceId: app.id,
          resourceName: app.name,
          ...(app.type === 'module' && { actionType: MODULE_VERSION_AUDIT_KEYS.PROMOTE }),
          metadata: {
            data: {
              name: 'Version Promoted',
              versionId: version.id,
              currentEnvironmentId: promoteVersionDto.currentEnvironmentId,
            },
          },
        });
        return { editorEnvironment: nextEnvironment, environments };
      }
    });
  }
  async createDraftVersion(
    app: App,
    user: User,
    draftVersionDto: DraftVersionDto,
    manager?: EntityManager
  ): Promise<AppVersion> {
    const { versionFromId, versionType } = draftVersionDto;
    const parentVersion = await this.versionRepository.findVersion(versionFromId);
    const childVersionApps = await this.versionRepository.findParentVersionApps(versionFromId);
    const childVersionAppsCount = childVersionApps.length;
    const appVersionNames = parentVersion?.appId
      ? (await this.versionRepository.getAllVersions(parentVersion.appId, manager)).map((v) => v.name)
      : [];
    const createVersionDto: VersionCreateDto = {
      ...draftVersionDto,
      versionName: draftVersionName(parentVersion?.name, childVersionAppsCount, appVersionNames),
      versionDescription: '',
      versionType: versionType,
    };

    // Git single-branch keeps exactly one draft on the default branch. When the caller opts to
    // replace (the "Replace with new draft" action from the version selector), atomically swap the
    // existing draft for a fresh one cloned from the chosen saved version instead of tripping the
    // single-draft guard. Only applies to git single-branch (git-off allows many drafts; multi-branch
    // patches via feature branches). Runs through the same before/after hooks so history is captured.
    if (draftVersionDto.replace) {
      const details = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
      if (details.isEnabled && !details.isMultiBranchingEnabled) {
        const context = await this.beforeVersionCreate(app, user, createVersionDto);
        const replaced = await this.versionsUtilService.replaceDraftVersion(app, user, createVersionDto);
        await this.afterVersionCreate(context, replaced, app, user);
        return replaced;
      }
    }

    const draftVersion = await this.createVersion(app, user, createVersionDto);
    return draftVersion;
  }
}
