import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { assertReleaseBaseline } from './release-baseline';
import { EntityManager, In } from 'typeorm';
import {
  AppCreateDto,
  AppListDto,
  AppUpdateDto,
  RestrictedAccessInfoDto,
  ValidateAppAccessDto,
  ValidateAppAccessResponseDto,
  VersionReleaseDto,
} from './dto';
import { APP_TYPES, APPS_PAGE_SIZE, FEATURE_KEY } from './constants';
import { AbilityUtilService } from '@modules/ability/util.service';
import { camelizeKeys, decamelizeKeys } from 'humps';
import { serializeDataQueries } from '@modules/data-queries/serialization.helper';
import { App } from '@entities/app.entity';
import { Folder } from '@entities/folder.entity';
import { getAppDataRevision, VIEWER_LICENSE_FIELDS } from './app-data-revision';
import { isPublicAppAllowed } from './public-app-plan';
import { isFolderVisibleToUser } from '@modules/folder-apps/folder-visibility';

import { AppBase } from '@entities/app_base.entity';
import { AppsUtilService } from './util.service';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { plainToClass } from 'class-transformer';
import { AppAbility } from '@modules/app/decorators/ability.decorator';
import { VersionRepository } from '@modules/versions/repository';
import { MODULE_VERSION_AUDIT_KEYS } from '@modules/modules/constants';
import { AppVersion, AppVersionStatus, AppVersionType } from '@entities/app_version.entity';
import { skipAppEditingVersionHydration } from './subscribers/apps.subscriber';

type AppListItem = AppBase & {
  appVersions?: AppVersion[];
  moduleContainer?: unknown;
  folderIds?: string[];
  editingVersion?: AppVersion;
  isStub?: boolean;
};
import { AppsRepository } from './repository';
import { FoldersUtilService } from '@modules/folders/util.service';
import { FolderAppsUtilService } from '@modules/folder-apps/util.service';
import { PageService } from './services/page.service';
import { EventsService } from './services/event.service';
import { ComponentsService } from './services/component.service';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { AppEnvironment } from '@entities/app_environments.entity';
import { OrganizationThemesUtilService } from '@modules/organization-themes/util.service';
import { IAppsService } from './interfaces/IService';
import { AiUtilService } from '@modules/ai/util.service';
import { RequestContext } from '@modules/request-context/service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { MODULES } from '@modules/app/constants/modules';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { APP_OPENED_EVENT } from '@modules/app-usage-analytics/constants';
import { AppOpenedEvent } from '@modules/app-usage-analytics/types';
import { WorkflowSchedule } from '@entities/workflow_schedule.entity';
import { DataQueryFolder } from '@entities/data_query_folder.entity';
import { DataQueryFolderMapping } from '@entities/data_query_folder_mapping.entity';
import { DataQuery } from '@entities/data_query.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { OrganizationGitSyncRepository } from '@modules/git-sync/repository';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import {
  assertNotGitLicenseLocked,
  assertGitSyncEditAllowedForOrg,
} from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { Component } from '@entities/component.entity';
import { Page } from '@entities/page.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { Organization } from '@entities/organization.entity';
import { isSuperAdmin } from '@helpers/utils.helper';
import { FolderAppsService } from '@modules/folder-apps/service';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { actingUser } from '@modules/external-apis/helpers/acting-user';
import {
  AppV2ResponseDto,
  CreateAppV2Dto,
  ListAppsV2QueryDto,
  ListAppsV2ResponseDto,
  UpdateAppV2Dto,
  appV2Row,
  toAppV2Response,
  toListAppsV2Response,
} from './dto/v2';
import { PERMISSION_RESOURCE_BY_APP_TYPE, viewableAppIdsV2 } from './ability/v2-visibility';
import { asV2AppConflict } from './helpers/v2-conflict';
import { asV2VersionError, v2VersionError } from '@modules/versions/helpers/v2-errors';
import { VersionV2ResponseDto, toVersionV2Response } from '@modules/versions/dto/v2';
import { canMutateFolderApp } from '@modules/folder-apps/ability/folder-app-permission';
import { FEATURE_KEY as FOLDER_APP_FEATURE } from '@modules/folder-apps/constants';
import { UserAllPermissions } from '@modules/app/types';
import { UserPermissions } from '@modules/ability/types';
import { MenuAppsResponseDto } from './dto/menu-apps';
import { AppFolderRow, canOpenReleasedApp, ListedApp, toMenuApps } from './menu-apps.helper';
import { decamelizeKeysKeepingVariableMaps } from '@helpers/variable-map-keys.helper';
import { CodeModeSourceService } from '@modules/code-mode-source/service';
import { VERSION_RULE, withVersionRule } from '@modules/versions/helpers/version-rule';

// App type → the UserPermissions bucket holding its folder's resolved access.
// Add an entry here (not another ternary arm) when a new folder-owning app type is introduced.
// A folder row with what the dashboard's folder visibility rule reads.
type MenuAppFolderRow = AppFolderRow & { folderCreatedBy: string | null };

const FOLDER_RESOURCE_TYPE_BY_APP_TYPE: Partial<Record<APP_TYPES, MODULES>> = {
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOW_FOLDER,
  [APP_TYPES.MODULE]: MODULES.MODULE_FOLDER,
};

@Injectable()
export class AppsService implements IAppsService {
  // Property injection, as in AppsController, so edition subclasses keep their constructors.
  @Optional() @Inject(CodeModeSourceService) protected readonly codeModeSourceService?: CodeModeSourceService;

  constructor(
    protected readonly appsUtilService: AppsUtilService,
    protected readonly licenseTermsService: LicenseTermsService,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly versionRepository: VersionRepository,
    protected readonly appRepository: AppsRepository,
    protected readonly foldersUtilService: FoldersUtilService,
    protected readonly folderAppsUtilService: FolderAppsUtilService,
    protected readonly pageService: PageService,
    protected readonly eventService: EventsService,
    protected readonly organizationThemeUtilService: OrganizationThemesUtilService,
    protected readonly aiUtilService: AiUtilService,
    protected readonly componentsService: ComponentsService,
    protected readonly eventEmitter: EventEmitter2,
    protected readonly abilityService: AbilityService,
    protected readonly organizationGitRepository: OrganizationGitSyncRepository,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    protected readonly folderAppsService: FolderAppsService,
    protected readonly groupPermissionsRepository: GroupPermissionsRepository
  ) {}
  async create(user: User, appCreateDto: AppCreateDto, manager?: EntityManager) {
    const { name, icon, type, prompt } = appCreateDto;
    // Git configured but license expired/invalid → workspace is read-only; block creates.
    await assertNotGitLicenseLocked(this.gitSyncConfigsUtilService, user.organizationId);
    return await dbTransactionWrap(async (manager: EntityManager) => {
      let branchId = appCreateDto.branchId;
      if (!branchId) {
        const { options } = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
        branchId = options.defaultBranch?.id;
      }

      // Reject app creation on the default branch when multi-branching is enabled.
      // Apps must be authored on feature branches and merged in; creating
      // directly on main would bypass the git-sync review flow entirely.
      // Single-branch mode (and no-multi-branch-license) is exempt — there are no feature
      // branches, so the default branch IS the working branch.
      if (branchId) {
        if (!(await manager.count(WorkspaceBranch, { where: { id: branchId, organizationId: user.organizationId } }))) {
          throw new BadRequestException('Branch not found in this workspace');
        }
        const { isMultiBranchingEnabled } = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
        if (isMultiBranchingEnabled) {
          const targetBranch = await manager.findOne(WorkspaceBranch, {
            where: { id: branchId, organizationId: user.organizationId },
            select: ['id', 'isDefault'],
          });
          if (targetBranch?.isDefault) {
            throw new BadRequestException('Apps cannot be created on the default branch. Switch to a feature branch.');
          }
        }
      }

      // Metadata (name/slug/icon) is written directly during creation —
      // appsUtilService.create routes it onto app_versions for every app type. No
      // follow-up update call needed.
      const app = await this.appsUtilService.create(name, user, type as APP_TYPES, !!prompt, manager, branchId, icon);

      // A brand-new app/module has never been committed, so it must stay
      // isSynced=false regardless of git being enabled — same as every other
      // creation path (feature-branch, datasource).

      // Mirror the metadata onto the in-memory App so the response carries the values
      // just written to app_versions. app.slug is already correct for every type —
      // appsUtilService.create's versionSlug mirror (Task 3) sets it unconditionally.
      app.name = name;
      app.icon = icon ?? null;
      app.isPublic = false;

      //APP_CREATE audit.
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
        userId: user.id,
        organizationId: user.organizationId,
        resourceId: app.id,
        resourceName: app.name,
        resourceData: {
          appSlug: app.slug,
          isPublic: app.isPublic,
        },
        metadata: {
          icon: icon || null,
        },
      });

      return decamelizeKeysKeepingVariableMaps(app);
    }, manager);
  }

  async validatePrivateAppAccess(
    app: App,
    ability: AppAbility,
    user: User,
    validateAppAccessDto: ValidateAppAccessDto
  ) {
    const { accessType, versionName, environmentName, versionId, envId, branchId } = validateAppAccessDto;
    // Non-workflow apps carry slug/name/icon/isPublic on app_versions, not apps.* — hydrate
    // them onto the in-memory App entity using the request's branch context if provided,
    // otherwise the helper resolves default branch BRANCH (git-sync) / any version (non-git-sync).
    await this.appsUtilService.overlayAppMetadata(app, branchId);
    const response = {
      id: app.id,
      slug: app.slug,
      type: app.type,
    };
    // Check permissions - first check app-level, then folder-level
    let hasEditPermission = ability.can(FEATURE_KEY.UPDATE, App, app.id);
    const hasViewPermission = ability.can(FEATURE_KEY.GET_BY_SLUG, App, app.id);

    // If no app-level edit permission, check folder-level edit apps permission
    if (!hasEditPermission) {
      hasEditPermission = await this.checkFolderEditPermission(app.id, user, app.type);
    }

    // For preview/viewer access: enforce access type for users without edit permission
    if (!hasEditPermission) {
      if (app.type === APP_TYPES.MODULE && hasViewPermission) {
        // Build-with: user can open the module builder read-only.
        // If preview params are present we need version resolution — fall through.
        // Only short-circuit when there is nothing to resolve.
        if (!versionName && !environmentName && !versionId && !envId) {
          return plainToClass(ValidateAppAccessResponseDto, { ...response, canEdit: false });
        }
      } else {
        // Viewer role: require access_type=view explicitly; reject edit or missing
        if (accessType?.toLowerCase() !== 'view') {
          throw new ForbiddenException({
            organizationId: app.organizationId,
            type: 'restricted-preview',
          });
        }
      }
    }
    /* If the request comes from preview which needs version id */
    if (versionName || environmentName || (versionId && envId)) {
      // Check permissions (already computed above)

      if (!hasEditPermission && !hasViewPermission) {
        throw new ForbiddenException(
          JSON.stringify({
            organizationId: app.organizationId,
          })
        );
      }

      /* Adding backward compatibility for old URLs */
      const version = versionId
        ? await this.versionRepository.findById(versionId, app.id)
        : versionName
          ? await this.versionRepository.findByName(versionName, app.id)
          : // Handle version retrieval based on env
            await this.versionRepository.findLatestVersionForEnvironment(
              app.id,
              envId,
              environmentName,
              app.organizationId
            );

      if (!version) {
        // Check if the app is in stub state (pulled from git but not yet hydrated)
        const stubVersion = await this.versionRepository.findOne({ where: { appId: app.id, isStub: true } });
        if (stubVersion) {
          throw new NotFoundException('app-not-ready');
        }
        throw new NotFoundException("Couldn't found app version. Please check the version name");
      }

      const environment = await this.appsUtilService.validateVersionEnvironment(
        environmentName,
        envId,
        version.currentEnvironmentId,
        app.organizationId
      );

      // Validate environment access for all users (both builders and viewers)
      // Skip validation only for released environment (everyone with view access can see released)
      // Also skip validation for modules and workflows
      if (environment && app.type === APP_TYPES.FRONT_END) {
        const envName = environment.name.toLowerCase();

        // Always allow access to released environment for all users who can view the app
        if (envName !== 'released') {
          const request = RequestContext?.currentContext?.req as any;
          const userPermissions = request?.tj_user_permissions;
          const appPermissions = userPermissions?.APP;

          let hasEnvironmentAccess = false;
          if (appPermissions) {
            switch (envName) {
              case 'development':
                hasEnvironmentAccess = AbilityUtilService.canAccessAppInEnvironment(
                  appPermissions,
                  app.id,
                  'development'
                );
                break;
              case 'staging':
                hasEnvironmentAccess = AbilityUtilService.canAccessAppInEnvironment(appPermissions, app.id, 'staging');
                break;
              case 'production':
                hasEnvironmentAccess = AbilityUtilService.canAccessAppInEnvironment(
                  appPermissions,
                  app.id,
                  'production'
                );
                break;
            }
          }

          // If user doesn't have access to this environment, reject with restricted-preview
          // Apply to all users (builders and viewers)
          if (!hasEnvironmentAccess) {
            throw new ForbiddenException('restricted-preview');
          }
        }
      }
      if (version) response['versionName'] = version.name;
      if (envId) response['environmentName'] = environment.name;
      response['versionId'] = version.id;
      response['environmentId'] = environment.id;
    }
    if (!hasEditPermission && app.type === APP_TYPES.MODULE && hasViewPermission) {
      response['canEdit'] = false;
    }
    return plainToClass(ValidateAppAccessResponseDto, response);
  }

  async validateReleasedApp(
    ability: AppAbility,
    app: App,
    // Undefined for an anonymous visitor of a public app.
    user?: User,
    // A signed-in workspace member on a public app; only counted as an app open.
    publicAppViewer?: User
  ): Promise<{ id: string; slug: string; currentVersionId: string; appDataRevision: string | null }> {
    if (!app.currentVersionId) {
      // ability is undefined for unauthenticated visitors on a public app - the guard
      // lets them through without computing one. No ability means no edit permission.
      const editPermission = ability?.can(FEATURE_KEY.UPDATE, App, app.id) ?? false;
      const errorResponse = {
        statusCode: HttpStatus.NOT_IMPLEMENTED,
        error: 'App is not released yet',
        message: { error: 'App is not released yet', editPermission },
      };
      throw new HttpException(errorResponse, HttpStatus.NOT_IMPLEMENTED);
    }

    const opener = user ?? publicAppViewer;
    if (opener) this.emitAppOpened(app, opener);

    return {
      id: app.id,
      slug: app.slug,
      currentVersionId: app.currentVersionId,
      appDataRevision: await getAppDataRevision(this.appRepository.manager, app, {
        versionId: app.currentVersionId,
        userId: user?.id,
        licenseTerms: await this.licenseTermsService.getLicenseTerms(VIEWER_LICENSE_FIELDS, app.organizationId),
      }),
    };
  }

  private emitAppOpened(app: App, user: User): void {
    const event: AppOpenedEvent = {
      event: 'app_opened',
      userId: user.id,
      timestamp: new Date().toISOString(),
      properties: {
        workspaceId: app.organizationId,
        appId: app.id,
        appVersionId: app.currentVersionId,
        environment: 'production',
      },
    };
    this.eventEmitter.emit(APP_OPENED_EVENT, event);
  }

  async getAppAuthenticationConfig(slug: string) {
    if (!slug || slug.length > 250) {
      throw new BadRequestException('Invalid app slug');
    }

    // Only plain app columns are returned, so skip AppsSubscriber.afterLoad: the slug path loads
    // one App per matching version row, and each afterLoad holds extra pooled connections —
    // enough to starve the pool for apps with many versions. Scoped to this caller so other
    // findByIdOrSlug callers keep their hydrated fields.
    const app = await skipAppEditingVersionHydration.run(true, () => this.appRepository.findByIdOrSlug(slug));

    if (!app) {
      throw new NotFoundException('App not found');
    }

    return {
      name: app.name,
      slug: app.slug,
      isPublic: app.isPublic,
      organizationId: app.organizationId,
    };
  }

  async getRestrictedAccessInfo(slug: string, user: User): Promise<RestrictedAccessInfoDto> {
    // Scoped to the requesting user's organization so this never leaks app names across workspaces.
    // null lets the repository resolve the workspace's default branch itself.
    const app = await this.appRepository.findBySlug(slug, user.organizationId, null);

    if (!app) {
      throw new NotFoundException('App not found');
    }

    const folderApp = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(FolderApp, { where: { appId: app.id }, relations: ['folder'] })
    );

    return plainToClass(RestrictedAccessInfoDto, {
      appName: app.name,
      folderName: folderApp?.folder?.name ?? null,
    });
  }

  async update(app: App, appUpdateDto: AppUpdateDto, user: User, manager?: EntityManager) {
    const { id: userId, organizationId } = user;
    const { name, editingVersionId } = appUpdateDto;
    // Git configured but license expired/invalid → workspace is read-only; block metadata edits.
    await assertNotGitLicenseLocked(this.gitSyncConfigsUtilService, app.organizationId);
    const { isEnabled: isGitSyncEnabled, isMultiBranchingEnabled } = await this.gitSyncConfigsUtilService.getDetails(
      app.organizationId
    );

    // Block metadata edits on the default branch when multi-branching is enabled. These fields
    // (name/slug/icon/is_public) must be edited from a feature branch — the change then
    // flows to the default branch via push + merge. Single-branch mode (and
    // non-git-sync workspaces) are exempt too — the default branch is the working branch;
    // util.service.update writes to all VERSION rows.
    if (isGitSyncEnabled && isMultiBranchingEnabled) {
      const blockedFields: string[] = [];
      if (appUpdateDto.name !== undefined) blockedFields.push('name');
      if (appUpdateDto.slug !== undefined) blockedFields.push('slug');
      if (appUpdateDto.icon !== undefined) blockedFields.push('icon');
      if (appUpdateDto.is_public !== undefined) blockedFields.push('is_public');
      if (appUpdateDto.workflow_enabled !== undefined) blockedFields.push('workflow_enabled');

      if (blockedFields.length > 0) {
        // Require an explicit branch_id (resolved from the branch_id query param). Without it
        // the server can't tell whether the request is targeting the default branch or a
        // sub-branch, and util.service.update would otherwise fan the write out across
        // every VERSION row of the app — leaking sub-branch edits into the default branch.
        if (!appUpdateDto.branch_id) {
          throw new BadRequestException(
            `Editing ${blockedFields.join(', ')} requires a feature branch context (missing branch_id).`
          );
        }
        const branch = await this.appRepository.manager.findOne(WorkspaceBranch, {
          where: { id: appUpdateDto.branch_id, organizationId: app.organizationId },
          select: ['id', 'isDefault'],
        });
        // Unknown branch → treat as block. Default branch → block unless the app version
        // is unsynced (pre-git / never pushed) — those are always editable.
        if (!branch || branch.isDefault) {
          const versionToCheck = editingVersionId
            ? await this.versionRepository.findOne({ where: { id: editingVersionId }, select: ['id', 'isSynced'] })
            : await this.versionRepository.findOne({
                where: { appId: app.id, branchId: appUpdateDto.branch_id },
                select: ['id', 'isSynced'],
                order: { createdAt: 'DESC' },
              });
          if (versionToCheck?.isSynced !== false) {
            throw new BadRequestException(
              `Editing ${blockedFields.join(', ')} isn't allowed on the default branch. Switch to a feature branch in app builder to update.`
            );
          }
        }
      }
    }

    // Rename additionally requires a draft version when git-sync is on (so the new name
    // lands on an editable version, not a published one).
    // Unsynced apps are exempt — they haven't been pushed to git so they're always editable.
    if (name && name !== app.name && isGitSyncEnabled) {
      const versionForRename = editingVersionId
        ? await this.versionRepository.findOne({ where: { id: editingVersionId }, select: ['id', 'isSynced'] })
        : await this.versionRepository.findOne({
            where: { appId: app.id, branchId: appUpdateDto.branch_id },
            select: ['id', 'isSynced'],
            order: { createdAt: 'DESC' },
          });
      if (versionForRename?.isSynced !== false) {
        const draftVersion = await this.versionRepository.findOne({
          where: {
            appId: app.id,
            status: AppVersionStatus.DRAFT,
          },
        });
        if (!draftVersion) {
          throw new BadRequestException('Cannot rename app. Please create a draft version first to rename the app.');
        }
      }
    }

    const result = await this.appsUtilService.update(app, appUpdateDto, organizationId, manager);
    if (name && name != app.name) {
      const appRenameDto = {
        user: user,
        organizationId: organizationId,
        app: app,
        appUpdateDto: appUpdateDto,
        editingVersionId: editingVersionId,
      };
      await this.eventEmitter.emit('app-rename-commit', appRenameDto);
    }

    if (appUpdateDto.is_maintenance_on !== undefined && appUpdateDto.is_maintenance_on !== app.isMaintenanceOn) {
      this.eventEmitter.emit('app.maintenance-toggled', {
        appId: app.id,
        isMaintenanceOn: appUpdateDto.is_maintenance_on,
      });
    }

    //APP_UPDATE audit
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId,
      organizationId,
      resourceId: app.id,
      resourceName: app.name,
      resourceData: {
        appSlug: app.slug,
        isPublic: app.isPublic,
        updatedFields: Object.keys(appUpdateDto),
      },
      metadata: { updateParams: { app: appUpdateDto } },
    });

    const response = decamelizeKeysKeepingVariableMaps(result);
    return response;
  }

  async delete(app: App, user: User, branchId?: string, manager?: EntityManager) {
    const { organizationId } = user;
    const { id } = app;

    // Git checks: block deleting a synced app on the default branch (multi-branch) or any
    // feature-branch delete (single-branch), and the whole workspace when license-locked.
    // Uses the resolved version's branch/synced state.
    const version = app.appVersions?.[0];
    await assertGitSyncEditAllowedForOrg(
      this.gitSyncConfigsUtilService,
      app.organizationId,
      { branchId: version?.branchId, status: version?.status, isSynced: version?.isSynced },
      app.type === APP_TYPES.MODULE ? 'module' : 'app'
    );
    if (app.type === APP_TYPES.MODULE) {
      await dbTransactionWrap(async (manager: EntityManager) => {
        const refCount = await manager
          .createQueryBuilder(Component, 'component')
          .innerJoin(Page, 'page', 'page.id = component.page_id')
          .innerJoin(AppVersion, 'appVersion', 'appVersion.id = page.app_version_id')
          .where("component.type = 'ModuleViewer'")
          .andWhere("component.properties::jsonb -> 'moduleAppId' ->> 'value' = :moduleId", { moduleId: app.id })
          .andWhere('appVersion.app_id != :appId', { appId: app.id })
          .getCount();
        if (refCount > 0) {
          throw new BadRequestException(
            'This module is currently used in one or more apps. Remove its dependencies before deleting it.'
          );
        }
      }, manager);
    }

    await dbTransactionWrap(async (manager: EntityManager) => {
      const schedules = await manager
        .createQueryBuilder(WorkflowSchedule, 'workflowSchedule')
        .innerJoinAndSelect('workflowSchedule.workflow', 'appVersion')
        .where('appVersion.appId = :appId', { appId: id })
        .getMany();

      // Emit event with schedule IDs for temporal schedule cleanup
      if (schedules.length > 0) {
        const scheduleIds = schedules.map((schedule) => schedule.id);
        this.eventEmitter.emit('app.deleted', {
          appId: id,
          scheduleIds: scheduleIds,
        });
      }

      // Clean up query folder data — no CASCADE exists for these tables
      const versions = await manager.find(AppVersion, { select: ['id'], where: { appId: id } });
      const versionIds = versions.map((v) => v.id);
      if (versionIds.length > 0) {
        const folders = await manager.find(DataQueryFolder, { where: { appVersionId: In(versionIds) } });
        const folderIds = folders.map((f) => f.id);
        const queries = await manager.find(DataQuery, { select: ['id'], where: { appVersionId: In(versionIds) } });
        const queryIds = queries.map((q) => q.id);
        const allChildIds = [...folderIds, ...queryIds];

        if (allChildIds.length > 0) {
          await manager.delete(DataQueryFolderMapping, { childId: In(allChildIds) });
        }
        if (folderIds.length > 0) {
          await manager.delete(DataQueryFolder, { appVersionId: In(versionIds) });
        }
      }

      await manager.delete(App, { id, organizationId });
    }, manager);

    // The listener writes on its own connection, so a caller holding the transaction emits after its commit.
    if (!manager) await this.eventEmitter.emitAsync('ai.conversations.deleted', { organizationId });

    //APP_DELETE audit
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: app.id,
      resourceName: app.name,
      resourceData: {
        appSlug: app.slug,
        isPublic: app.isPublic,
      },
    });
  }

  async getAllApps(user: User, appListDto: AppListDto, isGetAll: boolean): Promise<any> {
    const { folderId, page, searchKey, type, context } = appListDto;
    // When no branchId is provided (e.g. end users) and the workspace has git-sync
    // configured, fall back to the default branch so only default-branch apps surface.
    // Non-git-sync workspaces have no orgGit; branchId stays undefined and the no-branch
    // overlay below picks any version row's metadata per app.
    const branchId = await this.resolveDashboardBranchId(user, appListDto.branchId);
    const pageNum = parseInt(page || '1');
    const manager = this.appRepository.manager;

    // AppsSubscriber.afterLoad would otherwise fire one AppVersion query per loaded App.
    // hydrateEditingVersionInBulk replaces those with a single IN-list query at the end.
    return skipAppEditingVersionHydration.run(true, async () => {
      const { apps, totalCount, folderCount } = await this.fetchDashboardApps(
        user,
        pageNum,
        searchKey,
        type,
        isGetAll,
        branchId,
        folderId,
        manager,
        context
      );

      await this.overlayVersionMetadata(apps, user, branchId, manager);

      if (isGetAll) {
        await this.hydrateEditingVersionInBulk(apps, manager);
        return decamelizeKeys({ apps });
      }

      if (type === APP_TYPES.MODULE) {
        await this.attachModuleContainers(apps, user.organizationId, manager);
      }
      await this.attachFolderIds(apps, manager);
      await this.hydrateEditingVersionInBulk(apps, manager);

      const pageTotal = folderId ? folderCount : totalCount;
      return decamelizeKeys({
        meta: {
          total_pages: Math.ceil(pageTotal / APPS_PAGE_SIZE),
          total_count: totalCount,
          folder_count: folderCount,
          current_page: pageNum,
        },
        apps,
      });
    });
  }

  // Name, slug, icon and public flag live on the version row. Copies them onto each listed app
  // from the branch in scope, or from the default branch's (or any) version row without one.
  private async overlayVersionMetadata(
    apps: AppListItem[],
    user: User,
    branchId: string | undefined,
    manager: EntityManager
  ): Promise<void> {
    // When a branch is in scope, `appVersions[0]` is the branch-specific version for
    // every type — util.service.ts's `applyAppVersionsJoin` INNER JOINs all three, so
    // `!branchVersion` is unreachable and the guard below is defensive only. Without a
    // branch, nothing is joined: route those apps through the appId-keyed
    // default-branch query instead of leaving their metadata unresolved.
    const unresolvedAppIds: string[] = [];
    if (branchId) {
      for (const app of apps) {
        const branchVersion = app?.appVersions?.[0];
        if (!branchVersion) {
          unresolvedAppIds.push(app.id);
          continue;
        }
        // Falls back to apps.*: a 3.21.58 workflow's version has no name until the data phase.
        this.versionRepository.overlayMetadata(app, branchVersion);
      }
    } else {
      unresolvedAppIds.push(...apps.map((a) => a.id));
    }

    // Resolve metadata for apps the branch join above didn't cover.
    //   - Git enabled: pull per-app metadata from the default branch row.
    //   - Git off:     any version row works (every row carries identical metadata).
    if (unresolvedAppIds.length > 0) {
      const { options } = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
      const defaultBranchId = options.defaultBranch?.id;
      const qb = manager
        .createQueryBuilder()
        .select('DISTINCT ON (av.app_id) av.app_id', 'app_id')
        .addSelect('av.app_name', 'app_name')
        .addSelect('av.slug', 'slug')
        .addSelect('av.icon', 'icon')
        .addSelect('av.is_public', 'is_public')
        .from('app_versions', 'av')
        .where('av.app_id IN (:...appIds)', { appIds: unresolvedAppIds });
      if (defaultBranchId) {
        qb.andWhere('av.branch_id = :defaultBranchId', { defaultBranchId });
      }
      const rows: {
        app_id: string;
        app_name: string | null;
        slug: string | null;
        icon: string | null;
        is_public: boolean | null;
      }[] = await qb.getRawMany();
      const metaByAppId = new Map(rows.map((r) => [r.app_id, r]));
      for (const app of apps) {
        const meta = metaByAppId.get(app.id);
        if (!meta) continue;
        if (meta.app_name != null) app.name = meta.app_name;
        if (meta.slug != null) app.slug = meta.slug;
        if (meta.icon != null) app.icon = meta.icon;
        if (meta.is_public != null) app.isPublic = meta.is_public;
      }
    }
  }

  /**
   * Released front-end apps in the user's workspace that the user can open, with their
   * folders. Feeds the page menu's "All apps" nav item, which builds its links from this
   * list on every load so releases, renames, folder moves and access changes show up
   * without re-adding anything. Starts from the dashboard listing (default branch, where
   * releases live) and keeps the apps that pass the released-app access rule.
   */
  //
  // Runs on every viewer load, so it does only what the menu needs: the dashboard's visibility
  // query (already narrowed to id, name, slug and current version) and its name/slug overlay,
  // without the editing-version hydration the dashboard cards need. The branch and the user's
  // permissions are resolved once and shared by the listing, the access rule and the folders.
  async getMenuApps(user: User): Promise<MenuAppsResponseDto> {
    const branchId = await this.resolveDashboardBranchId(user);
    const userPermission: UserPermissions = await this.abilityService.resourceActionsPermission(user, {
      organizationId: user.organizationId,
      resources: [{ resource: MODULES.APP }, { resource: MODULES.FOLDER }],
    });
    const manager = this.appRepository.manager;

    // Loaded apps would otherwise each fire an AppVersion query from AppsSubscriber.afterLoad.
    const listed: AppListItem[] = await skipAppEditingVersionHydration.run(true, async () => {
      const apps = await this.appsUtilService.all(
        user,
        1,
        '',
        APP_TYPES.FRONT_END,
        true,
        branchId,
        undefined,
        userPermission
      );
      await this.overlayVersionMetadata(apps, user, branchId, manager);
      return apps;
    });

    const permissions = this.menuAppsPermissions(user, userPermission);
    const permitted: ListedApp[] = listed
      .filter((app) => canOpenReleasedApp(permissions, app.id))
      .map((app) => ({ id: app.id, name: app.name, slug: app.slug, currentVersionId: app.currentVersionId }));
    // Anyone can open a public app, so it is listed whether or not the user's groups grant it.
    const permittedIds = new Set(permitted.map((app) => app.id));
    const openable: ListedApp[] = [
      ...permitted,
      ...(await this.findPublicMenuApps(user.organizationId)).filter((app) => !permittedIds.has(app.id)),
    ];

    // Folders come from the apps the dashboard lists too: a folder holding one of those is
    // visible to an end user even when the menu lists none of its apps.
    const appIds = [...new Set([...openable.map((app) => app.id), ...listed.map((app) => app.id)])];
    const folderRows = appIds.length ? await this.findMenuAppFolders(user, appIds, branchId) : [];

    return { apps: toMenuApps(openable, this.visibleMenuAppFolders(user, userPermission, listed, folderRows)) };
  }

  /**
   * Folder rows of the folders the dashboard shows this user. An app the user can open (a public
   * one, say) can sit in a folder they cannot see; it is listed without that folder.
   */
  private visibleMenuAppFolders(
    user: User,
    userPermission: UserPermissions,
    dashboardApps: { id: string }[],
    folderRows: MenuAppFolderRow[]
  ): AppFolderRow[] {
    const dashboardAppIds = new Set(dashboardApps.map((app) => app.id));
    const foldersWithVisibleApps = new Set(
      folderRows.filter((row) => dashboardAppIds.has(row.appId)).map((row) => row.folderId)
    );
    return folderRows.filter((row) =>
      isFolderVisibleToUser(
        { id: row.folderId, createdBy: row.folderCreatedBy, hasVisibleApps: foldersWithVisibleApps.has(row.folderId) },
        user,
        !!userPermission?.isAdmin,
        userPermission?.[MODULES.FOLDER]
      )
    );
  }

  /**
   * The page menu of a released app for a visitor who is not signed in to its workspace: the
   * workspace's public released apps. Folder names are internal to the workspace, so the apps
   * are listed without them.
   */
  async getPublicMenuApps(app: App): Promise<MenuAppsResponseDto> {
    return { apps: toMenuApps(await this.findPublicMenuApps(app.organizationId), []) };
  }

  // Public released apps of a workspace, or none when its plan does not allow public apps.
  private async findPublicMenuApps(organizationId: string): Promise<ListedApp[]> {
    if (!(await isPublicAppAllowed(this.licenseTermsService, organizationId))) return [];
    return this.appRepository.findPublicReleasedApps(organizationId);
  }

  // Folder membership is branch-scoped; releases live on the default branch, so read its rows.
  private async findMenuAppFolders(
    user: User,
    appIds: string[],
    branchId: string | undefined
  ): Promise<MenuAppFolderRow[]> {
    const query = this.appRepository.manager
      .createQueryBuilder(FolderApp, 'folderApp')
      .innerJoin('folderApp.folder', 'folder')
      .select('folderApp.appId', 'appId')
      .addSelect('folder.id', 'folderId')
      .addSelect('folder.name', 'folderName')
      .addSelect('folder.createdBy', 'folderCreatedBy')
      .where('folderApp.appId IN (:...appIds)', { appIds })
      .andWhere('folder.organizationId = :organizationId', { organizationId: user.organizationId });
    if (branchId) query.andWhere('folderApp.branchId = :branchId', { branchId });
    return query.getRawMany();
  }

  // The shape defineAppAbility reads, as the app guard builds it for the APP resource.
  private menuAppsPermissions(user: User, userPermission: UserPermissions): UserAllPermissions {
    const resource = [{ resourceType: MODULES.APP }];
    return {
      userPermission,
      superAdmin: !!userPermission?.isSuperAdmin,
      isAdmin: !!userPermission?.isAdmin,
      isBuilder: !!userPermission?.isBuilder,
      isEndUser: !!userPermission?.isEndUser,
      user,
      resource,
    };
  }

  // End users with no branchId would otherwise see apps across every branch; default to the org's default branch.
  private async resolveDashboardBranchId(user: User, providedBranchId?: string): Promise<string | undefined> {
    if (providedBranchId) return providedBranchId;
    const { options } = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
    return options.defaultBranch?.id;
  }

  private async fetchDashboardApps(
    user: User,
    page: number,
    searchKey: string,
    type: string,
    isGetAll: boolean,
    branchId: string | undefined,
    folderId: string | undefined,
    manager: EntityManager,
    context?: string
  ): Promise<{ apps: AppListItem[]; totalCount: number; folderCount: number }> {
    if (folderId) {
      const folder = await this.foldersUtilService.findOne(folderId, user.organizationId, manager);
      // page=0 signals "return all" — used when isGetAll=true to skip pagination
      const pageArg = isGetAll ? 0 : page;
      const [{ viewableApps, totalCount: folderCount }, totalCount] = await Promise.all([
        this.folderAppsUtilService.getAppsFor(user, folder, pageArg, searchKey, type as APP_TYPES, branchId),
        this.appsUtilService.count(user, searchKey, type as APP_TYPES, branchId),
      ]);
      // getAppsFor doesn't stamp isAppSynced (unlike allWithCount/all). Stamp here so
      // app cards inside a folder show the same sync state as the top-level listing.
      await this.appsUtilService.stampIsAppSynced(viewableApps, branchId, type);
      return { apps: viewableApps, totalCount, folderCount };
    }
    if (isGetAll) {
      const apps = await this.appsUtilService.all(user, page, searchKey, type, true, branchId, context);
      return { apps, totalCount: 0, folderCount: 0 };
    }
    const { apps, totalCount } = await this.appsUtilService.allWithCount(
      user,
      page,
      searchKey,
      type,
      branchId,
      context
    );
    return { apps, totalCount, folderCount: 0 };
  }

  private async attachModuleContainers(
    apps: AppListItem[],
    organizationId: string,
    manager: EntityManager
  ): Promise<void> {
    const versionIds = apps.map((app) => app.appVersions?.[0]?.id).filter((id): id is string => Boolean(id));
    const moduleContainerByVersion = await this.pageService.findModuleContainersForVersions(
      versionIds,
      organizationId,
      manager
    );
    for (const app of apps) {
      const versionId = app.appVersions?.[0]?.id;
      app.moduleContainer = versionId ? (moduleContainerByVersion.get(versionId) ?? null) : null;
    }
  }

  private async attachFolderIds(apps: AppListItem[], manager: EntityManager): Promise<void> {
    const appIds = apps.map((a) => a.id);
    if (appIds.length === 0) return;
    const folderApps = await manager
      .createQueryBuilder(FolderApp, 'folderApp')
      .where('folderApp.appId IN (:...appIds)', { appIds })
      .getMany();
    const folderIdsByApp = new Map<string, string[]>();
    for (const fa of folderApps) {
      const ids = folderIdsByApp.get(fa.appId) ?? [];
      ids.push(fa.folderId);
      folderIdsByApp.set(fa.appId, ids);
    }
    for (const app of apps) {
      app.folderIds = folderIdsByApp.get(app.id) ?? [];
    }
  }

  private async hydrateEditingVersionInBulk(apps: AppListItem[], manager: EntityManager): Promise<void> {
    if (apps.length === 0) return;
    const appIds = apps.map((a) => a.id).filter(Boolean);
    if (appIds.length === 0) return;

    // Whitelist — skip heavy JSONB (definition, globalSettings, pageSettings).
    const editingVersions = await manager
      .createQueryBuilder(AppVersion, 'av')
      .select([
        'av.id',
        'av.name',
        'av.appId',
        'av.branchId',
        'av.versionType',
        'av.isStub',
        'av.currentEnvironmentId',
        'av.homePageId',
        'av.moduleReferenceId',
        'av.co_relation_id',
        'av.createdAt',
        'av.updatedAt',
      ])
      .distinctOn(['av.appId'])
      .where('av.appId IN (:...appIds)', { appIds })
      .andWhere('av.versionType != :branch', { branch: AppVersionType.BRANCH })
      .andWhere('av.isStub = :isStub', { isStub: false })
      .orderBy('av.appId', 'ASC')
      .addOrderBy('av.updatedAt', 'DESC')
      .getMany();

    const editingByAppId = new Map(editingVersions.map((v) => [v.appId, v]));
    for (const app of apps) {
      const v = editingByAppId.get(app.id);
      app.editingVersion = v;
      app.isStub = !v;
    }
  }

  async findTooljetDbTables(appId: string): Promise<{ table_id: string }[]> {
    return await this.appsUtilService.findTooljetDbTables(appId); //moved to util
  }

  /**
   * Set `app.editingVersion` to the right row given the request's branch context.
   *
   * The subscriber leaves `editingVersion` undefined for git-enabled non-workflow
   * apps (branch context is required for a deterministic pick). This method
   * fills it in:
   *
   *   - Workflow or git-disabled: subscriber already picked the row — no-op.
   *   - Git-enabled, x-branch-id header present: load the BRANCH/VERSION row
   *     for that branch (DRAFT). On a sub-branch this is the BRANCH-type DRAFT;
   *     on the default branch this is the VERSION-type DRAFT.
   *   - Git-enabled, no header: fall back to the default-branch DRAFT.
   *   - Stub rows still resolve so the caller can decide how to react (the EE
   *     getOne triggers hydration; CE returns the row as-is).
   */
  private async resolveBranchAwareEditingVersion(app: App, branchId?: string): Promise<void> {
    if (app.editingVersion) return; // subscriber already set it (workflow / git-off)

    const { options } = await this.gitSyncConfigsUtilService.getDetails(app.organizationId);
    const defaultBranchId = options.defaultBranch?.id;
    if (!defaultBranchId) return; // git off — subscriber should have handled it

    const targetBranchId = branchId ?? defaultBranchId;
    const version = await this.versionRepository.findOne({
      where: { appId: app.id, branchId: targetBranchId, isStub: false },
      relations: ['branch'],
      // Draft first (enum order DRAFT < PUBLISHED): the 3.21.58 upgrade moves the released row onto the branch.
      order: { status: 'ASC', updatedAt: 'DESC' },
    });
    if (version) {
      if (version.versionType === AppVersionType.BRANCH && version.branch?.name) {
        version.displayName = version.branch.name;
      }
      app.editingVersion = version;
      (app as any).isStub = false;
    } else {
      (app as any).isStub = true;
    }
  }

  async getOne(app: App, user: User, branchId?: string): Promise<any> {
    // The subscriber leaves editingVersion undefined for git-enabled non-workflow
    // apps — branch context is required for a deterministic pick. Resolve it
    // here from x-branch-id (or fall back to the default branch's DRAFT).
    // Workflows + git-disabled apps already have editingVersion set by the
    // subscriber.
    await this.resolveBranchAwareEditingVersion(app, branchId);

    // Non-workflow apps store name/slug/icon/isPublic on app_versions; project them
    // onto the in-memory App so the JSON response carries the correct values.
    await this.appsUtilService.overlayAppMetadata(app, branchId);
    const response = decamelizeKeysKeepingVariableMaps(app);

    const dataQueriesForVersion = app.editingVersion
      ? await this.versionRepository.findDataQueriesForVersion(app.editingVersion.id)
      : [];

    const pagesForVersion = app.editingVersion ? await this.pageService.findPagesForVersion(app.editingVersion.id) : [];
    const eventsForVersion = app.editingVersion
      ? await this.eventService.findEventsForVersion(app.editingVersion.id)
      : [];

    response['data_queries'] = serializeDataQueries(dataQueriesForVersion);
    response['definition'] = app.editingVersion?.definition;
    response['pages'] = this.appsUtilService.mergeDefaultComponentData(pagesForVersion);
    response['events'] = eventsForVersion;
    response['linkedApps'] = await this.appsUtilService.collectLinkedAppsForResponse(
      pagesForVersion,
      eventsForVersion,
      app.organizationId,
      branchId
    );

    //! if editing version exists, camelize the definition
    if (app.editingVersion) {
      const appTheme = await this.organizationThemeUtilService.getTheme(
        user.organizationId,
        response['editing_version']['global_settings']?.['theme']?.['id']
      );
      // null global_settings on branch DRAFT/legacy versions — guard before theme assignment
      if (response['editing_version']['global_settings']) {
        response['editing_version']['global_settings']['theme'] = appTheme;
      } else {
        response['editing_version']['global_settings'] = { theme: appTheme };
      }

      if (app.editingVersion.definition) {
        response['editing_version'] = {
          ...response['editing_version'],
          definition: camelizeKeys(app.editingVersion.definition),
        };
      }
    }

    if (response['editing_version']) {
      const hasMultiEnvLicense = await this.licenseTermsService.getLicenseTerms(
        LICENSE_FIELD.MULTI_ENVIRONMENT,
        app.organizationId
      );
      let shouldFreezeEditor = false;
      let appVersionEnvironment: AppEnvironment;
      if (hasMultiEnvLicense) {
        appVersionEnvironment = await this.appEnvironmentUtilService.get(
          user.organizationId,
          response['editing_version']['current_environment_id']
        );
        shouldFreezeEditor = appVersionEnvironment.priority > 1;
      } else {
        appVersionEnvironment = await this.appEnvironmentUtilService.getByPriority(user.organizationId);
        response['editing_version']['current_environment_id'] = appVersionEnvironment.id;
      }
      response['should_freeze_editor'] = shouldFreezeEditor;
      // Check if editing version is a draft
      const editingVersion = response['editing_version'];

      // Modules also freeze when the editing version is non-draft, regardless of git state
      if (app.type === APP_TYPES.MODULE && editingVersion?.status && editingVersion.status !== AppVersionStatus.DRAFT) {
        response['should_freeze_editor'] = true;
      }
      response['editorEnvironment'] = {
        id: appVersionEnvironment.id,
        name: appVersionEnvironment.name,
      };

      // Inject app theme
      const appTheme = await this.organizationThemeUtilService.getTheme(
        user.organizationId,
        response['editing_version']['global_settings']?.['theme']?.['id']
      );
      // null global_settings on branch DRAFT/legacy versions — guard before theme assignment
      if (response['editing_version']['global_settings']) {
        response['editing_version']['global_settings']['theme'] = appTheme;
      } else {
        response['editing_version']['global_settings'] = { theme: appTheme };
      }

      // Strip JS libraries from globalSettings when the org's license doesn't include
      // the feature — the FE loads whatever arrives here, so the gate lives on the BE.
      const hasJsLibrariesAccess = await this.licenseTermsService.getLicenseTerms(
        LICENSE_FIELD.APP_JS_LIBRARIES,
        app.organizationId
      );
      if (!hasJsLibrariesAccess) {
        delete response['editing_version']['global_settings']['libraries'];
        delete response['editing_version']['global_settings']['preloadedScript'];
      }
    }
    return response;
  }

  async getBySlug(app: App, user: User): Promise<any> {
    const prepareResponse = async (app) => {
      // Unauthenticated access to a public app with no released version must not
      // fall through to the editing (draft) version — surface a 501 so the FE
      // redirects to url-unavailable instead of leaking draft content.
      if (!app.currentVersionId && !user) {
        throw new HttpException(
          {
            statusCode: HttpStatus.NOT_IMPLEMENTED,
            error: 'App is not released yet',
            message: { error: 'App is not released yet' },
          },
          HttpStatus.NOT_IMPLEMENTED
        );
      }

      // app.editingVersion is populated by AppSubscriber.afterLoad ONLY when
      // git sync is off (or when the entity is a workflow). For git-enabled
      // front-end / module apps the subscriber returns early without
      // populating it, so we need a hard fallback to currentVersionId. If
      // neither is available the app has no resolvable version and we can't
      // serve the slug — throw a clear 404 instead of crashing on a
      // findVersion(undefined) call further down.
      const versionId = app.currentVersionId ?? app.editingVersion?.id;
      if (!versionId) {
        throw new NotFoundException('No released or editing version found for this app');
      }
      const versionToLoad = await this.versionRepository.findVersion(versionId);

      const pagesForVersion = app.editingVersion ? await this.pageService.findPagesForVersion(versionToLoad.id) : [];
      const eventsForVersion = app.editingVersion ? await this.eventService.findEventsForVersion(versionToLoad.id) : [];
      const appTheme = await this.organizationThemeUtilService.getTheme(
        app.organizationId,
        versionToLoad?.globalSettings?.theme?.id
      );

      if (app?.isPublic && user) {
        RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
          userId: user.id,
          organizationId: user.organizationId,
          resourceId: app.id,
          resourceName: app.name,
          resourceType: MODULES.APP,
        });
      }

      // Strip JS libraries from globalSettings when the org's license doesn't include
      // the feature — the FE loads whatever arrives here, so the gate lives on the BE.
      const hasJsLibrariesAccess = await this.licenseTermsService.getLicenseTerms(
        LICENSE_FIELD.APP_JS_LIBRARIES,
        app.organizationId
      );
      const globalSettings = { ...versionToLoad.globalSettings, theme: appTheme };
      if (!hasJsLibrariesAccess) {
        delete globalSettings.libraries;
        delete globalSettings.preloadedScript;
      }

      // serialize
      // NOTE: no `definition` field here (unlike getOne) — legacy duplicate of `pages` below,
      // confirmed unused by any FE consumer of the slug-based viewer/released-app path (the
      // only consumer, the Workflows editor, reads it via getOne/GET-apps-:id instead). Was
      // ~25% of this endpoint's response bytes for no reason.
      return {
        id: app.id,
        current_version_id: app['currentVersionId'],
        data_queries: serializeDataQueries(versionToLoad?.dataQueries),
        is_public: app.isPublic,
        is_maintenance_on: app.isMaintenanceOn,
        name: app.name,
        slug: app.slug,
        events: eventsForVersion,
        pages: this.appsUtilService.mergeDefaultComponentData(pagesForVersion),
        homePageId: versionToLoad.homePageId,
        globalSettings,
        showViewerNavigation: versionToLoad.showViewerNavigation,
        pageSettings: versionToLoad?.pageSettings,
        appId: app.id,
        editing_version: {
          id: versionToLoad.id,
          name: versionToLoad.name,
          status: versionToLoad.status,
        },
      };
    };

    const response = await prepareResponse(app);

    const modules = await this.appsUtilService.fetchModules(app, false, undefined);

    response['modules'] = await Promise.all(modules.map((module) => prepareResponse(module)));

    // Top-level linkedApps map: covers main app + every module
    // Helps frontend to resolve go-to-app link for any correlationId referenced
    const allPages = [...response['pages'], ...response['modules'].flatMap((m) => m.pages ?? [])];
    const allEvents = [...response['events'], ...response['modules'].flatMap((m) => m.events ?? [])];
    response['linkedApps'] = await this.appsUtilService.collectLinkedAppsForResponse(
      allPages,
      allEvents,
      app.organizationId
    );

    return response;
  }

  async release(app: App, user: User, versionReleaseDto: VersionReleaseDto, outerManager?: EntityManager) {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const { versionToBeReleased } = versionReleaseDto;
      const { id: appId } = app;
      //check if the app version is eligible for release
      const currentEnvironment: AppEnvironment = await manager
        .createQueryBuilder(AppEnvironment, 'app_environments')
        .select([
          'app_environments.id',
          'app_environments.name',
          'app_environments.isDefault',
          'app_environments.priority',
        ])
        .innerJoinAndSelect('app_versions', 'app_versions', 'app_versions.current_environment_id = app_environments.id')
        .where('app_versions.id = :versionToBeReleased', {
          versionToBeReleased,
        })
        .getOne();

      const isMultiEnvironmentEnabled = await this.licenseTermsService.getLicenseTerms(
        LICENSE_FIELD.MULTI_ENVIRONMENT,
        user.organizationId
      );
      /*
          Allow version release only if the environment is on
          production with a valid license or
          expired license and development environment (priority no.1) (CE rollback)
          */

      if (isMultiEnvironmentEnabled && !currentEnvironment?.isDefault) {
        throw withVersionRule(
          new BadRequestException('You can only release when the version is promoted to production'),
          VERSION_RULE.NOT_IN_PRODUCTION
        );
      }

      await this.appsUtilService.checkModulesReleasedInApp(versionToBeReleased, user.organizationId, manager);
      // Apps and modules alike: EE release() reaches this through super.release.
      await this.appsUtilService.checkLibraryQueriesReleasedInApp(versionToBeReleased, user.organizationId, manager);
      await assertReleaseBaseline(manager, appId, versionReleaseDto.expectedReleasedVersionId);
      await this.appsUtilService.checkWorkflowsReleasedInApp(versionToBeReleased, user.organizationId, manager);
      await this.beforeVersionRelease(manager, appId, versionToBeReleased);

      // Get version details for audit log
      const releasedVersion = await this.versionRepository.findVersion(versionToBeReleased);

      // Validate slug uniqueness against other released apps (non-workflow only)
      if (app.type !== 'workflow') {
        // Canonical slug = the metadata source-of-truth row, resolved the same way as
        // everywhere else (resolveMetadataVersion): git-on → the non-stub DRAFT
        // version_type='version' row on the default branch; git-off → any non-stub row
        // on the default branch. Feature-branch in-flight slugs and stub placeholder
        // slugs are excluded, so they can't drive the uniqueness check.
        const slugVersion = await this.versionRepository.resolveMetadataVersion(manager, app);

        if (slugVersion?.slug) {
          // Mirror the canonical slug model (schema-changes.md): a released app's
          // public slug is resolved instance-wide and type-scoped by findAppBySlug,
          // so the release gate must reject the slug if any OTHER released app of the
          // SAME type holds it anywhere on the instance — case-insensitively. Org
          // scope would miss cross-workspace routing clashes; type scope lets an app
          // and a module share a slug, as the write triggers allow. Stubs are skipped
          // (they carry only a random-UUID placeholder slug).
          const conflictingReleasedApp = await manager
            .createQueryBuilder(AppVersion, 'av')
            .innerJoin('apps', 'a', 'a.id = av.app_id')
            .where('LOWER(av.slug) = LOWER(:slug)', { slug: slugVersion.slug })
            .andWhere('a.type = :appType', { appType: app.type })
            .andWhere('a.id != :appId', { appId })
            .andWhere('a.current_version_id IS NOT NULL')
            .andWhere('av.is_stub = false')
            .getOne();
          if (conflictingReleasedApp) {
            throw withVersionRule(
              new BadRequestException('Cannot release — slug conflicts with another released app.'),
              VERSION_RULE.SLUG_CONFLICT
            );
          }
        }
      }

      await manager.update(App, appId, { currentVersionId: versionToBeReleased });
      await this.versionRepository.updateVersion(versionToBeReleased, { releasedAt: new Date() }, manager);
      await this.afterVersionRelease(manager, appId, versionToBeReleased, user.id);

      //APP_RELEASE audit
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
        userId: user.id,
        organizationId: user.organizationId,
        resourceId: app.id,
        resourceName: app.name,
        ...(app.type === 'module' && { actionType: MODULE_VERSION_AUDIT_KEYS.RELEASE }),
        resourceData: {
          appSlug: app.slug,
          isPublic: app.isPublic,
          releasedVersionId: versionToBeReleased,
          releasedVersionName: releasedVersion?.name,
          environmentId: currentEnvironment?.id,
          environmentName: currentEnvironment?.name,
        },
        metadata: { data: { name: 'App Released', versionToBeReleased: versionReleaseDto.versionToBeReleased } },
      });
      return;
    }, outerManager);
  }

  async releaseVersionV2(
    workspace: Organization,
    app: App,
    version: AppVersion,
    requestUser?: User
  ): Promise<VersionV2ResponseDto> {
    if (app.currentVersionId === version.id) throw new ConflictException('The version is already released');
    if (version.status === AppVersionStatus.DRAFT) {
      throw v2VersionError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'You cannot release a draft version. Save the version first.',
        'CANNOT_RELEASE_DRAFT'
      );
    }
    await asV2VersionError(async () => this.codeModeSourceService?.assertReleasable(app, version.id));
    await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      await asV2VersionError(() => this.release(app, actor, { versionToBeReleased: version.id }, manager));
    });
    return toVersionV2Response(await this.versionRepository.findByIdentifier(version.id, app.id), version.id);
  }

  /**
   * Check if user has folder-level edit permission for the app.
   * This checks if the app belongs to any folder where the user has canEditApps permission.
   */
  protected async checkFolderEditPermission(appId: string, user: User, appType: APP_TYPES): Promise<boolean> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const folderResource = FOLDER_RESOURCE_TYPE_BY_APP_TYPE[appType] ?? MODULES.FOLDER;
      // Get folder permissions from the ability service
      const userPermissions = await this.abilityService.resourceActionsPermission(user, {
        resources: [{ resource: folderResource }],
        organizationId: user.organizationId,
      });

      const folderPermissions = userPermissions?.[folderResource];
      if (!folderPermissions) {
        return false;
      }

      // Get the folders this app belongs to
      const folderApps = await manager
        .createQueryBuilder(FolderApp, 'folder_apps')
        .where('folder_apps.app_id = :appId', { appId })
        .getMany();

      // Apps not in any folder should NOT get folder-level edit permission
      if (!folderApps || folderApps.length === 0) {
        return false;
      }

      // If user can edit apps in all folders AND app is in at least one folder, grant edit
      if (folderPermissions.isAllEditApps) {
        return true;
      }

      // Check if any of the app's folders are in the list of folders where user can edit apps
      const appFolderIds = folderApps.map((fa) => fa.folderId);
      const editableFolderIds = folderPermissions.editAppsInFoldersId || [];

      return appFolderIds.some((folderId) => editableFolderIds.includes(folderId));
    });
  }

  // The dashboard's module delete; Enterprise first refuses a module other apps still embed.
  async deleteModule(module: App, user: User, branchId?: string, manager?: EntityManager): Promise<void> {
    return this.delete(module, user, branchId, manager);
  }

  // Enterprise queues the app's initial history snapshot; it reads on its own connection, so only after commit.
  protected captureInitialHistory(appId: string, userId: string): void {
    return;
  }

  async listAppsV2(
    workspace: Organization,
    query: ListAppsV2QueryDto,
    viewer?: User,
    type: APP_TYPES = APP_TYPES.FRONT_END
  ): Promise<ListAppsV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    const appIds =
      viewer && !isSuperAdmin(viewer)
        ? viewableAppIdsV2(
            await this.abilityService.resourceActionsPermission(viewer, {
              organizationId: workspace.id,
              resources: [{ resource: PERMISSION_RESOURCE_BY_APP_TYPE[type] }],
            }),
            type
          )
        : null;
    const { rows, totalCount } = await this.appRepository.queryWorkspaceApps({
      organizationId: workspace.id,
      type,
      search: query.search,
      folderId: query.folder_id,
      appIds,
      page,
      perPage,
    });
    return toListAppsV2Response(rows, { page, perPage, totalCount });
  }

  async getAppV2(app: App): Promise<AppV2ResponseDto> {
    return toAppV2Response(appV2Row(app, await this.appRepository.findFolderId(app.id, app.organizationId)));
  }

  async createAppV2(
    workspace: Organization,
    dto: CreateAppV2Dto,
    requestUser?: User,
    type: APP_TYPES = APP_TYPES.FRONT_END
  ): Promise<AppV2ResponseDto> {
    const { appId, actorId } = await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      if (dto.folder_id) {
        const folder = await this.assertFolderV2(dto.folder_id, workspace.id, type, manager);
        await this.assertFolderAppPermissionV2(requestUser && actor, FOLDER_APP_FEATURE.CREATE_FOLDER_APP, folder, {
          userId: actor.id,
          type,
        });
      }

      const created = await asV2AppConflict(() =>
        this.create(actor, plainToClass(AppCreateDto, { name: dto.name, type }), manager)
      );
      const app = await this.appRepository.findByIdentifier(created.id, workspace.id, type, manager);
      if (dto.slug !== undefined && dto.slug !== app.slug) {
        await this.updateAppMetadataV2(app, { slug: dto.slug }, actor, manager);
      }
      if (dto.folder_id) await this.folderAppsService.create(dto.folder_id, app.id, undefined, workspace.id, manager);
      return { appId: app.id, actorId: actor.id };
    });
    this.captureInitialHistory(appId, actorId);
    return this.getAppV2(await this.appRepository.findByIdentifier(appId, workspace.id, type));
  }

  async updateAppV2(
    workspace: Organization,
    app: App,
    dto: UpdateAppV2Dto,
    requestUser?: User
  ): Promise<AppV2ResponseDto> {
    const currentFolderId = await this.appRepository.findFolderId(app.id, workspace.id);
    const metadata: { name?: string; slug?: string } = {};
    if (dto.name !== undefined && dto.name !== app.name) metadata.name = dto.name;
    if (dto.slug !== undefined && dto.slug !== app.slug) metadata.slug = dto.slug;
    const movesFolder = dto.folder_id !== undefined && dto.folder_id !== currentFolderId;
    if (!Object.keys(metadata).length && !movesFolder) return toAppV2Response(appV2Row(app, currentFolderId));

    await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      if (movesFolder && dto.folder_id) {
        const folder = await this.assertFolderV2(dto.folder_id, workspace.id, app.type, manager);
        await this.assertFolderAppPermissionV2(requestUser && actor, FOLDER_APP_FEATURE.CREATE_FOLDER_APP, folder, app);
      } else if (movesFolder) {
        const folder = await this.foldersUtilService.findOne(currentFolderId, workspace.id, manager);
        await this.assertFolderAppPermissionV2(requestUser && actor, FOLDER_APP_FEATURE.DELETE_FOLDER_APP, folder, app);
      }
      if (Object.keys(metadata).length) await this.updateAppMetadataV2(app, metadata, actor, manager);
      if (movesFolder && dto.folder_id) {
        await this.folderAppsService.create(dto.folder_id, app.id, undefined, workspace.id, manager);
      } else if (movesFolder) {
        await this.folderAppsService.remove(currentFolderId, app.id, undefined, workspace.id, manager);
      }
    });
    return this.getAppV2(await this.appRepository.findByIdentifier(app.id, workspace.id, app.type as APP_TYPES));
  }

  async deleteAppV2(workspace: Organization, app: App, requestUser?: User): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      // The dashboard deletes on the branch in the session, which is the default branch unless one is picked.
      const branchId = await this.appRepository.findDefaultBranchId(workspace.id, manager);
      await asV2AppConflict(() =>
        app.type === APP_TYPES.MODULE
          ? this.deleteModule(app, actor, branchId ?? undefined, manager)
          : this.delete(app, actor, branchId ?? undefined, manager)
      );
    });
    await this.eventEmitter.emitAsync('ai.conversations.deleted', { organizationId: workspace.id });
  }

  private async updateAppMetadataV2(
    app: App,
    metadata: { name?: string; slug?: string },
    actor: User,
    manager: EntityManager
  ): Promise<void> {
    const branchId = await this.appRepository.findDefaultBranchId(app.organizationId, manager);
    const appUpdateDto = plainToClass(AppUpdateDto, { ...metadata, branch_id: branchId ?? undefined });
    await asV2AppConflict(() => this.update(app, appUpdateDto, actor, manager));
  }

  private async assertFolderV2(
    folderId: string,
    workspaceId: string,
    type: string,
    manager: EntityManager
  ): Promise<Folder> {
    const folder = await this.foldersUtilService.findOne(folderId, workspaceId, manager).catch((): null => null);
    if (!folder || folder.organizationId !== workspaceId || folder.type !== type) {
      throw new UnprocessableEntityException('folder_id does not name a folder of this type in the workspace');
    }
    return folder;
  }

  // The shared secret acts as the workspace admin, so only a PAT owner is checked.
  private async assertFolderAppPermissionV2(
    patOwner: User | undefined,
    feature: FOLDER_APP_FEATURE.CREATE_FOLDER_APP | FOLDER_APP_FEATURE.DELETE_FOLDER_APP,
    folder: Folder,
    app: Pick<App, 'userId' | 'type'> & Partial<Pick<App, 'id'>>
  ): Promise<void> {
    if (!patOwner) return;
    if (!(await canMutateFolderApp(this.abilityService, patOwner, feature, folder, app))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
  }

  /**
   * Hook called before a version becomes the released version - override in EE
   */
  protected async beforeVersionRelease(manager: EntityManager, appId: string, versionId: string): Promise<void> {
    // No-op in CE, EE overrides
  }

  /**
   * Hook called after a version becomes the released version - override in EE
   */
  protected async afterVersionRelease(
    manager: EntityManager,
    appId: string,
    versionId: string,
    userId?: string
  ): Promise<void> {
    // No-op in CE, EE overrides
  }
}
