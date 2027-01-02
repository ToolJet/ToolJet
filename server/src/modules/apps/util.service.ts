import { App } from '@entities/app.entity';
import { Page } from '@entities/page.entity';
import { User } from '@entities/user.entity';
import { dbTransactionWrap, getConnectionInstance } from '@helpers/database.helper';
import { skipAppEditingVersionHydration } from './subscribers/apps.subscriber';
import { DataBaseConstraints } from '@helpers/db_constraints.constants';
import { appVersionOnBranch, nullBranchLast, onBranch } from '@helpers/branch_scope.helper';
import { catchDbException, cleanObject } from '@helpers/utils.helper';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotAcceptableException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from '@entities/data_source.entity';
import { EntityManager, In, MoreThan, SelectQueryBuilder } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { AppsRepository } from './repository';
import { AppVersion, AppVersionStatus, AppVersionType } from '@entities/app_version.entity';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { VersionRepository } from '@modules/versions/repository';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { AppEnvironment } from '@entities/app_environments.entity';
import { Organization } from '@entities/organization.entity';
import { OrganizationRepository } from '@modules/organizations/repository';
import { USER_TYPE, WORKSPACE_STATUS } from '@modules/users/constants/lifecycle';
import { AppUpdateDto } from './dto';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { AppBase } from '@entities/app_base.entity';
import { MODULES } from '@modules/app/constants/modules';
import { componentTypes } from './services/widget-config';
import { dropNewContainerDefaults } from '@tooljet/widget-definitions';
import { cloneDeep, isArray, isPlainObject, merge, mergeWith } from 'lodash';
import { UserAppsPermissions, UserPermissions, UserWorkflowPermissions } from '@modules/ability/types';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { IAppsUtilService } from './interfaces/IUtilService';
import { AppVersionUpdateDto } from '@dto/app-version-update.dto';
import { APP_TYPES, APPS_PAGE_SIZE } from './constants';
import {
  consumerOptionUuidSql,
  LIBRARY_KIND,
  LibraryPin,
  LibraryPinRow,
  LibraryGateBlock,
  libraryReleaseBlock,
  libraryPromoteBlock,
  toLibraryPins,
  versionHasLibraryQueries,
} from '@modules/data-queries/library/library-query.util';
import { Component } from 'src/entities/component.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { Layout } from 'src/entities/layout.entity';
import { WorkspaceAppsResponseDto } from '@modules/external-apis/dto';
import { DataQuery } from '@entities/data_query.entity';
import { findTableIdsByName } from '@modules/tooljet-db/helpers/branch-scope';
import { InternalTable } from '@entities/internal_table.entity';
import { tableNamesInSqlQuery } from '@helpers/tooljet_db.helper';
import { isUUID } from 'class-validator';
import { resolveAllModuleViewersForVersion, ResolvedModuleViewer } from '@modules/versions/module-ref.util';
import {
  pinIsDraftSentinel,
  resolveAllWorkflowRefsForVersion,
  resolveWorkflowRef,
} from '@modules/versions/workflow-ref.util';
import { readWorkflowQueryRefs } from '@helpers/workflow_query_options.helper';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';

// Permission resource that gates access to each app type. Workflows have their own
// permission resource; everything else (front-end apps, modules) shares the APP resource.
const PERMISSION_RESOURCE_BY_APP_TYPE: Record<string, MODULES> = {
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOWS,
  [APP_TYPES.FRONT_END]: MODULES.APP,
  [APP_TYPES.MODULE]: MODULES.MODULES,
};
const DEFAULT_PERMISSION_RESOURCE = MODULES.APP;

@Injectable()
export class AppsUtilService implements IAppsUtilService {
  constructor(
    protected readonly appRepository: AppsRepository,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly versionRepository: VersionRepository,
    protected readonly licenseTermsService: LicenseTermsService,
    protected readonly organizationRepository: OrganizationRepository,
    protected readonly abilityService: AbilityService,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService
  ) {}
  async create(
    name: string,
    user: User,
    type: APP_TYPES,
    isInitialisedFromPrompt: boolean = false,
    manager: EntityManager,
    branchId?: string,
    icon?: string,
    iconColor?: string
  ): Promise<App> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      // Non-workflows store the user-facing name on app_versions.app_name. apps.name
      // is NULL for them so the table-level APP_NAME_UNIQUE constraint doesn't fire.
      //
      // Git-sync ON  → cross-app uniqueness is enforced by the partial unique index
      //                app_versions_app_name_branch_id_unique on
      //                (app_name, branch_id, type) WHERE version_type='branch'.
      //                No app-side check needed; the DB will reject duplicates.
      //
      // Git-sync OFF → the new non-workflow row lands on the org's default branch
      //                (branch_id is NOT NULL now). Pre-flight against other apps'
      //                default-branch rows so a clash returns a clean 409
      //                before the app_name uniqueness trigger fires. Type-scoped so
      //                a front-end app "Foo" doesn't collide with a module "Foo" —
      //                apps and modules share the table but live in separate
      //                dashboards.
      if (name) {
        const { isEnabled: isGitEnabled } = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
        if (!isGitEnabled) {
          const conflictingNameVersion = await manager
            .createQueryBuilder(AppVersion, 'av')
            .innerJoin(App, 'app', 'app.id = av.appId')
            .innerJoin('organization_git_sync_branches', 'wb', 'wb.id = av.branch_id AND wb.is_default = true')
            .where('av.app_name = :appName', { appName: name })
            .andWhere('av.version_type = :versionType', { versionType: AppVersionType.VERSION })
            .andWhere('app.organization_id = :organizationId', { organizationId: user.organizationId })
            .andWhere('app.type = :type', { type })
            .getOne();
          if (conflictingNameVersion) {
            throw new ConflictException('This app name is already taken.');
          }
        } else if (branchId) {
          // Git-sync ON + targeting a specific branch — mirror the
          // enforce_app_versions_app_name_branch_unique trigger BEFORE the
          // INSERT so a name clash returns a clean 409 instead of a
          // mid-INSERT trigger abort (which poisons the surrounding TX).
          const conflictingBranchVersion = await manager
            .createQueryBuilder(AppVersion, 'av')
            .innerJoin(App, 'app', 'app.id = av.appId')
            .where('av.app_name = :appName', { appName: name })
            .andWhere('av.branch_id = :branchId', { branchId })
            .andWhere('av.version_type = :versionType', { versionType: AppVersionType.BRANCH })
            .andWhere('app.organization_id = :organizationId', { organizationId: user.organizationId })
            .andWhere('app.type = :type', { type })
            .getOne();
          if (conflictingBranchVersion) {
            throw new ConflictException('This app name is already taken.');
          }
        }
      }

      const app = await catchDbException(() => {
        return manager.save(
          manager.create(App, {
            type,
            // Every app type — workflows included — stores name/icon on app_versions and
            // leaves apps.* null/placeholder. Resolve a workflow's name via
            // AppsRepository.findAllOrganizationWorkflows, never apps.name.
            name: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            organizationId: user.organizationId,
            userId: user.id,
            isMaintenanceOn: type === APP_TYPES.WORKFLOW ? true : false,
            ...(isInitialisedFromPrompt && {
              aiGenerationMetadata: {},
            }),
            isInitialisedFromPrompt: isInitialisedFromPrompt,
            ...(type === APP_TYPES.WORKFLOW && { workflowApiToken: uuidv4() }),
          })
        );
      }, [{ dbConstraint: DataBaseConstraints.APP_NAME_UNIQUE, message: 'This app name is already taken.' }]);

      // Slug placeholder is always the app's own id — guaranteed unique per app
      // (every app has a distinct id, so it never collides) and stable across
      // renames. User can still rename it later via the update endpoint.
      const versionSlug = app.id;

      const firstPriorityEnv = await this.appEnvironmentUtilService.get(user.organizationId, null, true, manager);

      // Resolve workspace branch once — used for both version creation and co_relation_id.
      let workspaceBranch: WorkspaceBranch | null = null;
      if (branchId) {
        workspaceBranch = await manager.findOne(WorkspaceBranch, { where: { id: branchId } });
      }
      const isNonDefaultBranch = !!(branchId && workspaceBranch && !workspaceBranch.isDefault);

      if (isNonDefaultBranch) {
        // Non-default workspace branch: create ONLY the branch-specific version.
        // No base version (branch_id=NULL) should exist for sub-branch apps —
        // it would incorrectly appear in the default branch's version dropdown.
        // The default branch gets its version via git pull/hydration.
        const defaultSettings = {
          appInMaintenance: false,
          canvasMaxWidth: 100,
          canvasMaxWidthType: '%',
          canvasMaxHeight: 2400,
          canvasBackgroundColor: 'var(--cc-appBackground-surface)',
          backgroundFxQuery: '',
          appMode: 'light',
        };
        // Wrap so the partial unique indexes on app_versions surface friendly errors:
        //   - app_versions_app_name_branch_id_unique (app_name, branch_id, type)
        //     WHERE version_type='branch' — sub-branch name clash within same type.
        //   - app_versions_slug_branch_id_unique (slug, branch_id, type) WHERE same —
        //     sub-branch slug clash. Placeholder is app.id, so this is effectively
        //     unreachable, but the guard stays as a defensive backstop.
        const branchVersion = await catchDbException(
          async () =>
            await manager.save(
              AppVersion,
              manager.create(AppVersion, {
                name: uuidv4(),
                appId: app.id,
                definition: {},
                currentEnvironmentId: firstPriorityEnv.id,
                status: AppVersionStatus.DRAFT,
                versionType: AppVersionType.BRANCH,
                branchId: branchId,
                // A freshly created app/module on a feature branch has never been pushed to git —
                // it must start unsynced so it's treated as new content until its first push
                // (which flips is_synced=true). Explicit so it doesn't depend on the column default.
                isSynced: false,
                // Multi-branch: a feature-branch draft is uncommitted from creation, regardless of isSynced.
                hasUncommittedChanges: true,
                showViewerNavigation: type === 'module' ? false : true,
                globalSettings: defaultSettings,
                pageSettings: {},
                createdAt: new Date(),
                updatedAt: new Date(),
                ...(type === APP_TYPES.MODULE && { moduleReferenceId: uuidv4() }),
                // Every type carries slug/appName/icon/isPublic on app_versions.
                // slug defaults to app.id (see versionSlug above); user can rename later.
                appName: name,
                slug: versionSlug,
                icon: icon ?? null,
                iconColor: iconColor ?? null,
                isPublic: false,
              })
            ),
          [
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_APP_NAME_BRANCH_UNIQUE,
              message: 'This app name is already taken.',
            },
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_SLUG_BRANCH_UNIQUE,
              message: 'This slug is already taken.',
            },
          ]
        );

        const branchHomePage = await manager.save(
          manager.create(Page, {
            name: 'Home',
            handle: 'home',
            appVersionId: branchVersion.id,
            index: 1,
            disabled: false,
            hidden: false,
            autoComputeLayout: true,
            appId: app.id,
          })
        );

        if (type === 'module') {
          const moduleContainer = await manager.save(
            manager.create(Component, {
              name: 'ModuleContainer',
              type: 'ModuleContainer',
              pageId: branchHomePage.id,
              properties: {
                inputItems: { value: [] },
                outputItems: { value: [] },
                visibility: { value: '{{true}}' },
              },
              general: {},
              styles: { backgroundColor: { value: '#fff' } },
              generalStyles: {},
              displayPreferences: {
                showOnDesktop: { value: '{{true}}' },
                showOnMobile: { value: '{{true}}' },
              },
              validation: {},
            })
          );
          await manager.save(
            manager.create(Layout, {
              component: moduleContainer,
              type: 'desktop',
              top: 50,
              left: 6,
              height: 400,
              width: 38,
            })
          );
          await manager.save(
            manager.create(Layout, {
              component: moduleContainer,
              type: 'mobile',
              top: 50,
              left: 6,
              height: 400,
              width: 38,
            })
          );
        }

        branchVersion.homePageId = branchHomePage.id;
        await manager.save(branchVersion);
      } else {
        // Default branch or no git sync: standard creation flow.
        // Base version gets 'v1' — user-visible, renameable via version manager.
        // For non-workflows, seed the version's metadata so app_versions stays in sync
        // with the user-facing name/slug/icon/isPublic from the moment the app is created.
        //
        // branch_id is NOT NULL — resolve the org's default branch when no explicit
        // branchId was provided (git-sync off, or a default-branch call from the client).
        const effectiveBranchId: string | undefined =
          branchId ??
          (
            await manager.findOne(WorkspaceBranch, {
              where: { organizationId: user.organizationId, isDefault: true },
              select: ['id'],
            })
          )?.id;

        // Wrap so the partial unique index app_versions_slug_default_branch_unique
        // (slug, type WHERE status='DRAFT' AND branch_id IS NOT NULL AND
        // version_type='version') surfaces a friendly error if the slug placeholder
        // collides — that index governs default-branch DRAFT rows instance-wide.
        const appVersion = await catchDbException(
          async () =>
            await this.versionRepository.createOne(
              'v1',
              app.id,
              firstPriorityEnv.id,
              null,
              manager,
              effectiveBranchId,
              {
                appName: name,
                slug: versionSlug,
                icon: icon ?? null,
                iconColor: iconColor ?? null,
                isPublic: false,
              }
            ),
          [
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_SLUG_DEFAULT_BRANCH_UNIQUE,
              message: 'This slug is already taken.',
            },
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_APP_NAME_BRANCH_UNIQUE,
              message: 'This app name is already taken.',
            },
          ]
        );

        const defaultHomePage = await manager.save(
          manager.create(Page, {
            name: 'Home',
            handle: 'home',
            appVersionId: appVersion.id,
            index: 1,
            disabled: false,
            hidden: false,
            autoComputeLayout: true,
            appId: app.id,
          })
        );

        if (type === 'module') {
          const moduleContainer = await manager.save(
            manager.create(Component, {
              name: 'ModuleContainer',
              type: 'ModuleContainer',
              pageId: defaultHomePage.id,
              properties: {
                inputItems: { value: [] },
                outputItems: { value: [] },
                visibility: { value: '{{true}}' },
              },
              general: {},
              styles: { backgroundColor: { value: '#fff' } },
              generalStyles: {},
              displayPreferences: {
                showOnDesktop: { value: '{{true}}' },
                showOnMobile: { value: '{{true}}' },
              },
              validation: {},
            })
          );
          await manager.save(
            manager.create(Layout, {
              component: moduleContainer,
              type: 'desktop',
              top: 50,
              left: 6,
              height: 400,
              width: 38,
            })
          );
          await manager.save(
            manager.create(Layout, {
              component: moduleContainer,
              type: 'mobile',
              top: 50,
              left: 6,
              height: 400,
              width: 38,
            })
          );
        }

        // Every type carries slug/appName/icon/isPublic on app_versions.
        // slug defaults to app.id (see versionSlug above); user can rename later.
        appVersion.appName = name;
        appVersion.slug = versionSlug;
        appVersion.icon = icon ?? null;
        appVersion.iconColor = iconColor ?? null;
        appVersion.isPublic = false;
        appVersion.showViewerNavigation = type === 'module' ? false : true;
        appVersion.homePageId = defaultHomePage.id;
        appVersion.globalSettings = {
          appInMaintenance: false,
          canvasMaxWidth: 100,
          canvasMaxWidthType: '%',
          canvasMaxHeight: 2400,
          canvasBackgroundColor: 'var(--cc-appBackground-surface)',
          backgroundFxQuery: '',
          appMode: 'light',
        };
        await manager.save(appVersion);
      }

      // Set co_relation_id for git sync workspaces — always a fresh UUID, never app.id.
      // Modules always get co_relation_id regardless of workspace type:
      // ModuleViewer components reference modules by co_relation_id for stable cross-env resolution.
      if (branchId || type === APP_TYPES.MODULE) {
        const coRelationId = uuidv4();
        await manager.update(App, { id: app.id }, { co_relation_id: coRelationId });
        app.co_relation_id = coRelationId;
      }

      // Mirror the app_versions slug placeholder onto the in-memory App so callers
      // (e.g. AppsService.create's response) carry the value just written.
      app.slug = versionSlug;

      return app;
    }, manager);
  }

  async findAppWithIdOrSlug(slug: string, organizationId: string, branchId?: string): Promise<App> {
    let app: App;
    const defaultBranchId =
      (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;

    if (isUUID(slug)) {
      app = await this.appRepository.findById(slug, organizationId);
      if (!app) {
        /* UUID could also be a slug, try slug lookup as fallback */
        app = await this.appRepository.findBySlug(slug, organizationId, defaultBranchId);
      }
    } else {
      app = await this.appRepository.findBySlug(slug, organizationId, defaultBranchId);
    }

    if (!app) {
      throw new NotFoundException('App not found. Invalid app id');
    }
    return app;
  }

  async validateVersionEnvironment(
    environmentName: string,
    environmentId: string,
    currentEnvIdOfVersion: string,
    organizationId: string
  ): Promise<AppEnvironment> {
    const isMultiEnvironmentEnabled = await this.licenseTermsService.getLicenseTerms(
      LICENSE_FIELD.MULTI_ENVIRONMENT,
      organizationId
    );
    const isDevelopmentEnv = environmentName?.toLowerCase() === 'development';
    if (environmentName && !isDevelopmentEnv && !isMultiEnvironmentEnabled) {
      throw new ForbiddenException('URL is not accessible. Multi-environment is not enabled');
    }

    const processEnvironmentName = environmentName
      ? environmentName
      : !isMultiEnvironmentEnabled
        ? 'development'
        : null;

    const environment: AppEnvironment = environmentId
      ? await this.appEnvironmentUtilService.get(organizationId, environmentId)
      : await this.appEnvironmentUtilService.getEnvironmentByName(processEnvironmentName, organizationId);
    if (!environment) {
      throw new NotFoundException("Couldn't found environment in the organization");
    }

    const currentEnvOfVersion: AppEnvironment = await this.appEnvironmentUtilService.get(
      organizationId,
      currentEnvIdOfVersion
    );
    if (environment.priority <= currentEnvOfVersion.priority) {
      return environment;
    } else {
      throw new NotAcceptableException('Version is not promoted to the environment yet.');
    }
  }

  getAppOrganizationDetails(app: App): Promise<Organization> {
    return this.organizationRepository.findOneOrFail({
      select: ['id', 'slug'],
      where: { id: app.organizationId, status: WORKSPACE_STATUS.ACTIVE },
    });
  }

  async update(app: App, appUpdateDto: AppUpdateDto, organizationId: string, manager?: EntityManager) {
    const currentVersionId = appUpdateDto.current_version_id;
    const isPublic = appUpdateDto.is_public;
    const isMaintenanceOn = appUpdateDto.is_maintenance_on;
    const workflowEnabled = appUpdateDto.workflow_enabled;
    const appBuilderMode = appUpdateDto.app_builder_mode;
    const { name, slug, icon, icon_color: iconColor } = appUpdateDto;
    const { id: appId, currentVersionId: lastReleasedVersion } = app;

    const branchId = appUpdateDto.branch_id;

    // Version-level fields, written to app_versions for every app type.
    const versionParams: Record<string, any> = {};
    if (slug !== undefined) versionParams.slug = slug;
    if (name !== undefined) versionParams.appName = name;
    if (icon !== undefined) versionParams.icon = icon;
    if (iconColor !== undefined) versionParams.iconColor = iconColor;
    if (isPublic !== undefined) versionParams.isPublic = isPublic;
    // Fifth branch-scoped version column. Never lands in appParams — apps.workflow_enabled
    // follows apps.is_public into disuse.
    if (workflowEnabled !== undefined) versionParams.workflowEnabled = workflowEnabled;

    // App-level fields (always written to apps table) -- name/slug/icon/isPublic
    // never land here for any type; they're version-level fields above.
    let appParams: Record<string, any> = {
      isMaintenanceOn,
      currentVersionId,
      appBuilderMode,
    };

    // cleanObject returns a new object; reassign, or the undefined-valued keys never get
    // stripped and Object.keys(appParams) below fires a spurious manager.update(App, ...)
    // on every call regardless of which fields the caller actually touched.
    appParams = cleanObject(appParams);
    cleanObject(versionParams);

    return await dbTransactionWrap(async (manager: EntityManager) => {
      // Setting current_version_id releases a version, so it passes the same release hooks.
      const isNewRelease = !!appParams.currentVersionId && currentVersionId !== lastReleasedVersion;
      if (appParams.currentVersionId) {
        if (isNewRelease) await this.beforeVersionRelease(manager, appId, currentVersionId);
        //check if the app version is eligible for release
        const currentEnvironment: AppEnvironment = await this.getEnvironmentOfVersion(currentVersionId, manager);

        const isMultiEnvironmentEnabled = await this.licenseTermsService.getLicenseTerms(
          LICENSE_FIELD.MULTI_ENVIRONMENT,
          organizationId
        );

        /*
        Allow version release only if the environment is on
        production with a valid license or
        expired license and development environment (priority no.1) (CE rollback)
        */

        if (isMultiEnvironmentEnabled && !currentEnvironment?.isDefault) {
          throw new BadRequestException('You can only release when the version is promoted to production');
        }

        let promotedFromQuery: string;
        if (!isMultiEnvironmentEnabled) {
          if (!currentEnvironment.isDefault) {
            /* For basic plan users, Promote to the production environment first then release it */
            const productionEnv = await this.appEnvironmentUtilService.get(organizationId, null, false, manager);
            await manager.update(AppVersion, currentVersionId, {
              currentEnvironmentId: productionEnv.id,
              promotedFrom: currentEnvironment.id,
            });
          }

          /* demote the last released environment back to the promoted_from (if not null) */
          if (lastReleasedVersion) {
            promotedFromQuery = `
            UPDATE app_versions
            SET current_environment_id = promoted_from
            WHERE promoted_from IS NOT NULL
            AND id = $1;`;
          }
        } else {
          if (lastReleasedVersion) {
            promotedFromQuery = `
            UPDATE app_versions
            SET promoted_from = NULL
            WHERE promoted_from IS NOT NULL
            AND id = $1;`;
          }
        }

        if (promotedFromQuery) {
          await manager.query(promotedFromQuery, [lastReleasedVersion]);
        }
      }

      // Slug conflict check — query app_versions.
      // Slug is the public app handle, resolved by findAppBySlug only on
      // default-branch rows. Mirrors the case-insensitive, instance-wide,
      // type-scoped, cross-app slug-uniqueness triggers so a collision surfaces
      // here as a friendly message instead of bubbling up as a trigger exception
      // from the manager.update further down. Sub-branch rows aren't
      // slug-addressable until they merge to the default branch.
      if (versionParams.slug) {
        // Same-branch collision. branchId is populated even for non-git-sync
        // workspaces now (resolves to the org's default branch, see
        // jwt.strategy.ts#resolveBranchId), so the check itself still runs the
        // same as before either way — only the message differs: non-git
        // workspaces should never see "branch" in an error they have no context
        // for.
        if (branchId) {
          // Slug namespaces are per apps.type, so an app and a module may share a slug.
          const conflictingVersion = await manager
            .createQueryBuilder(AppVersion, 'av')
            .innerJoin(App, 'a', 'a.id = av.app_id')
            .where('av.slug = :slug', { slug: versionParams.slug })
            .andWhere('av.branch_id = :branchId', { branchId })
            .andWhere('av.app_id <> :appId', { appId })
            .andWhere('a.type = :appType', { appType: app.type })
            .getOne();
          if (conflictingVersion) {
            const { isEnabled: isGitEnabled } = await this.gitSyncConfigsUtilService.getDetails(organizationId);
            throw new BadRequestException(
              isGitEnabled ? 'This slug is already taken on this branch.' : 'This slug is already taken.'
            );
          }
        }

        // Instance-wide default-branch slug uniqueness, scoped by apps.type.
        // Mirrors trg_app_versions_default_branch_slug_unique. Joining
        // organization_git_sync_branches with is_default=true spans every
        // workspace's default branch on this instance (every org has one now),
        // which is the multi-workspace collision case (e.g. two workspaces
        // pulled the same git repo and now share a slug on their default
        // branches). Stubs are skipped — they carry only a random-UUID
        // placeholder slug until hydrate writes the real one.
        const defaultBranchSlugCollision = await manager
          .createQueryBuilder(AppVersion, 'av')
          .innerJoin(App, 'a', 'a.id = av.app_id')
          .innerJoin('organization_git_sync_branches', 'wb', 'wb.id = av.branch_id AND wb.is_default = true')
          .where('LOWER(av.slug) = LOWER(:slug)', { slug: versionParams.slug })
          .andWhere('a.type = :appType', { appType: app.type })
          .andWhere('av.app_id <> :appId', { appId })
          .andWhere('av.is_stub = false')
          .select('av.id')
          .limit(1)
          .getOne();
        if (defaultBranchSlugCollision) {
          throw new BadRequestException('This slug is already taken.');
        }
      }

      // Cross-app app_name uniqueness on rename.
      //
      // Git-sync ON  → the metadata edit goes to a BRANCH-type row and the
      //                app_name uniqueness trigger rejects collisions at the DB.
      //                No app-side check needed here (branchId is set).
      // Git-sync OFF → the edit lands on the default-branch VERSION DRAFT row, so
      //                pre-flight against other apps' default-branch rows to throw
      //                a friendly error before the trigger fires. app_name lives on
      //                the default branch now (branch_id is NOT NULL). Filter by
      //                app.type so apps and modules can share names (separate
      //                dashboards, separate slug namespaces). Stubs are included —
      //                they carry the real app_name (only the slug is a placeholder).
      if (versionParams.appName && !branchId) {
        const { isEnabled: isGitEnabled } = await this.gitSyncConfigsUtilService.getDetails(organizationId);
        if (!isGitEnabled) {
          const conflictingNameVersion = await manager
            .createQueryBuilder(AppVersion, 'av')
            .innerJoin(App, 'app', 'app.id = av.appId')
            .innerJoin('organization_git_sync_branches', 'wb', 'wb.id = av.branch_id AND wb.is_default = true')
            .where('av.app_name = :appName', { appName: versionParams.appName })
            .andWhere('av.version_type = :versionType', { versionType: AppVersionType.VERSION })
            .andWhere('av.app_id != :appId', { appId })
            .andWhere('app.organization_id = :organizationId', { organizationId })
            .andWhere('app.type = :type', { type: app.type })
            .getOne();
          if (conflictingNameVersion) {
            throw new ConflictException('This app name is already taken.');
          }
        }
      }

      // Write version-level fields to app_versions. Route by git-sync
      // state, not just by whether branchId is supplied — the no-branchId case in a
      // git-enabled workspace should still go through the branch-aware path rather than
      // fanning the write out across NULL branch rows.
      if (Object.keys(versionParams).length > 0) {
        const details = await this.gitSyncConfigsUtilService.getDetails(organizationId);
        const isGitEnabled = details.isEnabled;

        if (isGitEnabled) {
          // Git-sync workspace. Sub-branch metadata edits go to the single BRANCH-type row
          // for the branch supplied by the caller. (Default-branch edits are already
          // blocked upstream in apps/service.ts:update — branchId is always a sub-branch
          // here.)
          if (!branchId) {
            throw new BadRequestException('Branch context is required to update metadata on a git-enabled workspace.');
          }
          // Match by (appId, branchId) without filtering on versionType so that
          // pre-git apps (version_type='version') on the default branch are also updated.
          // Sub-branch apps only have 'branch'-type rows for that branchId, so dropping
          // the versionType filter is safe for both code paths.
          const canonicalCondition: Record<string, any> = {
            appId,
            branchId,
          };
          await catchDbException(async () => {
            await manager.update(AppVersion, canonicalCondition, versionParams);
          }, [
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_APP_NAME_BRANCH_UNIQUE,
              message: 'This app name is already taken.',
            },
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_SLUG_BRANCH_UNIQUE,
              message: 'This slug is already taken.',
            },
            // Reaches here when an update touches a default-branch DRAFT VERSION-type
            // row (e.g. promote/release pathways) and the slug clashes instance-wide.
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_SLUG_DEFAULT_BRANCH_UNIQUE,
              message: 'This slug is already taken.',
            },
            {
              dbConstraint: DataBaseConstraints.APP_VERSION_WORKFLOW_SLUG_UNIQUE,
              message: 'This slug is already taken.',
            },
          ]);
          // name/slug/icon/is_public/workflow_enabled all travel through git, so a synced
          // draft now differs from its last push. Draft only: a push clears the flag on the
          // version it pushes, so flagging a published row here would block pulls for good.
          // Mirrors GitDirtyFlagInterceptor (guarded, so it's a no-op once already flagged).
          await manager.update(
            AppVersion,
            {
              ...canonicalCondition,
              status: AppVersionStatus.DRAFT,
              isSynced: true,
              hasUncommittedChanges: false,
            },
            { hasUncommittedChanges: true }
          );
        } else {
          // Non-git-sync flow: write metadata to the canonical default-branch DRAFT
          // version row. The DB metadata trigger (propagate_app_version_metadata) then
          // fans the change out to the app's other version_type='version' rows (published
          // snapshots), so no manual cross-version propagation is needed here.
          const defaultBranchId = details.options.defaultBranch?.id;
          if (defaultBranchId) {
            await catchDbException(async () => {
              const draftUpdate = await manager.update(
                AppVersion,
                {
                  appId,
                  branchId: defaultBranchId,
                  versionType: AppVersionType.VERSION,
                  status: AppVersionStatus.DRAFT,
                  isStub: false,
                },
                versionParams
              );

              // A git-off app can have NO draft row: create → save/publish flips the draft
              // to PUBLISHED and (unlike git-enabled apps) no continuity draft is seeded for
              // unsynced apps, so an app that was only ever saved/released has just
              // PUBLISHED version_type='version' rows. The draft-scoped update above then
              // matches nothing and the metadata edit is silently lost. When that happens,
              // fall back to writing every non-stub default-branch version row directly.
              // The propagate_app_version_metadata trigger only fans out from a DRAFT source,
              // so with no draft present we must update the saved rows ourselves to keep the
              // app's version rows consistent (mirrors resolveMetadataVersion, which reads
              // any non-stub default-branch row regardless of status).
              if (!draftUpdate.affected) {
                await manager.update(
                  AppVersion,
                  {
                    appId,
                    branchId: defaultBranchId,
                    versionType: AppVersionType.VERSION,
                    isStub: false,
                  },
                  versionParams
                );
              }
            }, [
              {
                dbConstraint: DataBaseConstraints.APP_VERSION_APP_NAME_BRANCH_UNIQUE,
                message: 'This app name is already taken.',
              },
              {
                dbConstraint: DataBaseConstraints.APP_VERSION_SLUG_DEFAULT_BRANCH_UNIQUE,
                message: 'This slug is already taken.',
              },
              {
                dbConstraint: DataBaseConstraints.APP_VERSION_WORKFLOW_SLUG_UNIQUE,
                message: 'This slug is already taken.',
              },
            ]);
          }
        }
      }

      // Write app-level fields to apps table
      if (Object.keys(appParams).length > 0) {
        const result = await catchDbException(async () => {
          return await manager.update(App, appId, appParams);
        }, [{ dbConstraint: DataBaseConstraints.APP_NAME_UNIQUE, message: 'This app name is already taken.' }]);
        if (isNewRelease) await this.afterVersionRelease(manager, appId, currentVersionId);
        return result;
      }
    }, manager);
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

  async updateWorflowVersion(version: AppVersion, body: AppVersionUpdateDto, app: App) {
    const { currentEnvironmentId, definition } = body;
    const { currentVersionId, organizationId } = app;
    let currentEnvironment: AppEnvironment;

    // Allow updates to non-released versions
    // Note: status and name updates are already handled by versionsUtilService.updateVersion
    // This function only handles workflow-specific fields: currentEnvironmentId and definition
    if (version.id === currentVersionId && !body?.is_user_switched_version && (currentEnvironmentId || definition))
      throw new BadRequestException('You cannot update a released version');

    if (currentEnvironmentId || definition) {
      currentEnvironment = await AppEnvironment.findOne({
        where: { id: version.currentEnvironmentId },
      });
    }

    const editableParams = {};

    //check if the user is trying to promote the environment & raise an error if the currentEnvironmentId is not correct
    if (currentEnvironmentId) {
      if (!(await this.licenseTermsService.getLicenseTerms(LICENSE_FIELD.MULTI_ENVIRONMENT, organizationId))) {
        throw new BadRequestException('You do not have permissions to perform this action');
      }

      if (version.currentEnvironmentId !== currentEnvironmentId) {
        throw new NotAcceptableException();
      }
      const nextEnvironment = await AppEnvironment.findOne({
        select: ['id'],
        where: {
          priority: MoreThan(currentEnvironment.priority),
          organizationId,
        },
        order: { priority: 'ASC' },
      });
      editableParams['currentEnvironmentId'] = nextEnvironment.id;
    }

    if (definition) {
      const environments = await AppEnvironment.count({
        where: {
          organizationId,
        },
      });
      if (environments > 1 && currentEnvironment.priority !== 1 && !body?.is_user_switched_version) {
        throw new BadRequestException('You cannot update a promoted version');
      }
      editableParams['definition'] = definition;
    }

    editableParams['updatedAt'] = new Date();

    return await this.versionRepository.update(version.id, editableParams);
  }

  protected async getEnvironmentOfVersion(versionId: string, manager: EntityManager): Promise<AppEnvironment> {
    return manager
      .createQueryBuilder(AppEnvironment, 'app_environments')
      .innerJoinAndSelect('app_versions', 'app_versions', 'app_versions.current_environment_id = app_environments.id')
      .where('app_versions.id = :versionId', {
        versionId,
      })
      .getOne();
  }

  async all(
    user: User,
    page: number,
    searchKey: string,
    type: string,
    isGetAll: boolean,
    branchId?: string,
    context?: string,
    // A caller that already built the user's permissions passes them, so they are not built twice.
    userPermission?: UserPermissions
  ): Promise<AppBase[]> {
    const qb = await this.buildViewableAppsQuery(
      user,
      type,
      searchKey,
      isGetAll,
      branchId,
      this.appRepository.manager,
      context,
      userPermission
    );
    if (isGetAll) return qb.getMany();
    const apps = await qb
      .take(APPS_PAGE_SIZE)
      .skip(APPS_PAGE_SIZE * (page - 1))
      .getMany();
    await this.stampIsAppSynced(apps, branchId, type);
    return apps;
  }

  async allWithCount(
    user: User,
    page: number,
    searchKey: string,
    type: string,
    branchId?: string,
    context?: string
  ): Promise<{ apps: AppBase[]; totalCount: number }> {
    const qb = await this.buildViewableAppsQuery(
      user,
      type,
      searchKey,
      false,
      branchId,
      this.appRepository.manager,
      context
    );
    const [apps, totalCount] = await qb
      .take(APPS_PAGE_SIZE)
      .skip(APPS_PAGE_SIZE * (page - 1))
      .getManyAndCount();
    await this.stampIsAppSynced(apps, branchId, type);
    return { apps, totalCount };
  }

  // Batch-check whether the DRAFT default-branch version has been pulled (isSynced=true).
  // Mirrors the app builder's developmentVersions.some(v => v.isSynced && v.status=DRAFT && v.versionType=version) check.
  // Only runs for FRONT_END apps in the git-sync flow (branchId present) — no-op for
  // all other app types and all non-git flows.
  async stampIsAppSynced(apps: AppBase[], branchId?: string, type?: string): Promise<void> {
    if (!branchId || !apps.length) return;
    const rows: { app_id: string }[] = await this.appRepository.manager.query(
      `SELECT DISTINCT av.app_id FROM app_versions av
       WHERE av.app_id = ANY($1::uuid[]) AND av.branch_id = $2::uuid AND av.is_synced = true
         AND av.version_type = 'version'
         AND (
           av.status = 'DRAFT'
           -- Special case: a 0-draft import collapses to a single synced PUBLISHED row
           -- (see AppImportExportService.createAppVersionsForImportedApp) — no DRAFT row
           -- ever exists to satisfy the normal check above. Only take this branch when no
           -- DRAFT row exists at all for the app on this branch, so it never overrides the
           -- normal DRAFT-based check once a real draft shows up.
           OR NOT EXISTS (
             SELECT 1 FROM app_versions av_draft
             WHERE av_draft.app_id = av.app_id AND av_draft.branch_id = $2::uuid
               AND av_draft.status = 'DRAFT' AND av_draft.version_type = 'version'
           )
         )`,
      [apps.map((a) => a.id), branchId]
    );
    const syncedIds = new Set(rows.map((r) => r.app_id));
    apps.forEach((a) => ((a as any).isAppSynced = syncedIds.has(a.id)));
    await this.stampHasUncommittedChanges(apps, branchId);
  }

  // Batch-check whether the draft has been edited since its last push (hasUncommittedChanges=true),
  // or is a feature-branch draft that was never pushed.
  // Same shape as stampIsAppSynced above, minus its version_type='version' filter — that scopes
  // it to the default branch only, but this needs to work on feature branches too (branchId
  // already disambiguates, so the type filter would just make this always false there).
  async stampHasUncommittedChanges(apps: AppBase[], branchId?: string): Promise<void> {
    if (!branchId || !apps.length) return;
    const rows: { app_id: string }[] = await this.appRepository.manager.query(
      `SELECT DISTINCT av.app_id FROM app_versions av
       WHERE av.app_id = ANY($1::uuid[]) AND av.branch_id = $2::uuid
         AND (
           av.has_uncommitted_changes = true
           -- A never-pushed feature-branch draft is uncommitted by definition. Branch drafts built
           -- through createVersion copy is_synced but not the flag, so derive it here. Pull stubs
           -- are placeholders, not content. The default branch is left out on purpose: apps made
           -- before git sync was enabled are unsynced there too, and would all light up.
           OR (av.version_type = 'branch' AND av.is_synced = false AND av.is_stub = false)
         )
         AND (
           av.status = 'DRAFT'
           OR NOT EXISTS (
             SELECT 1 FROM app_versions av_draft
             WHERE av_draft.app_id = av.app_id AND av_draft.branch_id = $2::uuid AND av_draft.status = 'DRAFT'
           )
         )`,
      [apps.map((a) => a.id), branchId]
    );
    const dirtyIds = new Set(rows.map((r) => r.app_id));
    apps.forEach((a) => ((a as any).hasUncommittedChanges = dirtyIds.has(a.id)));
  }

  private async buildViewableAppsQuery(
    user: User,
    type: string,
    searchKey: string,
    isGetAll: boolean,
    branchId: string | undefined,
    manager: EntityManager,
    context?: string,
    prebuiltPermission?: UserPermissions
  ) {
    const resourceType = PERMISSION_RESOURCE_BY_APP_TYPE[type] ?? DEFAULT_PERMISSION_RESOURCE;
    const userPermission =
      prebuiltPermission ??
      (await this.abilityService.resourceActionsPermission(user, {
        resources: [{ resource: resourceType }, { resource: MODULES.FOLDER }],
        organizationId: user.organizationId,
      }));
    // INNER JOIN enforces branch scope; skip EE NOT EXISTS predicate (~600x subplan cost)
    const willInnerJoinOnBranch = !!branchId;
    const qb = this.viewableAppsQueryUsingPermissions(
      user,
      userPermission[resourceType],
      manager,
      searchKey,
      isGetAll ? ['id', 'slug', 'name', 'currentVersionId', 'co_relation_id'] : undefined,
      type,
      branchId,
      willInnerJoinOnBranch,
      context
    );
    this.applyAppVersionsJoin(qb, type, branchId, isGetAll);
    return qb;
  }

  // Stub versions retained — net-new branch modules have only a stub.
  // UUID-name-leak handled by inner `versions`-aliased join in viewableAppsQueryUsingPermissions.
  private applyAppVersionsJoin(
    qb: SelectQueryBuilder<AppBase>,
    type: string,
    branchId: string | undefined,
    isGetAll: boolean
  ): void {
    const branchPick = `appVersions.id = (
      SELECT av_pick.id FROM app_versions av_pick
      WHERE av_pick.app_id = apps.id AND ${onBranch('av_pick.branch_id', 'branchId')}
      ORDER BY ${nullBranchLast('av_pick.branch_id')}, av_pick.is_stub ASC, av_pick.updated_at DESC
      LIMIT 1
    )`;
    if (type === APP_TYPES.MODULE) {
      if (branchId) {
        qb.innerJoinAndSelect('apps.appVersions', 'appVersions', branchPick, { branchId });
      } else {
        qb.leftJoinAndSelect('apps.appVersions', 'appVersions');
      }
    } else if (branchId && (type === APP_TYPES.FRONT_END || type === APP_TYPES.WORKFLOW)) {
      qb.innerJoinAndSelect('apps.appVersions', 'appVersions', branchPick, { branchId });
    }
  }

  protected viewableAppsQueryUsingPermissions(
    user: User,
    userAppPermissions: UserAppsPermissions | UserWorkflowPermissions,
    manager: EntityManager,
    searchKey?: string,
    select?: Array<string>,
    type?: string,
    branchId?: string,
    // consumed by the EE override (which applies addBranchFilter); unused in CE base

    _skipBranchScope?: boolean,
    context?: string
  ): SelectQueryBuilder<AppBase> {
    const viewableAppsQb = manager
      .createQueryBuilder(AppBase, 'apps')
      .innerJoin('apps.user', 'user')
      .addSelect(['user.firstName', 'user.lastName'])
      .where('apps.organizationId = :organizationId', { organizationId: user.organizationId });

    if (type === APP_TYPES.MODULE) {
      // Exclude stub versions: same rationale as the outer `all()` query — stubs
      // carry UUID names that must not be surfaced as selectable module versions.
      viewableAppsQb.leftJoinAndSelect('apps.appVersions', 'versions', 'versions.isStub = false');
    }

    if (type) {
      viewableAppsQb.andWhere('apps.type = :type', { type });
    }

    if (searchKey) {
      viewableAppsQb.andWhere(
        `EXISTS (SELECT 1 FROM app_versions av_s WHERE av_s.app_id = apps.id AND LOWER(av_s.app_name) LIKE :searchKey)`,
        { searchKey: `%${searchKey && searchKey.toLowerCase()}%` }
      );
    }

    if (select) {
      viewableAppsQb.select(select.map((col) => `apps.${col}`));
    }

    // Listing order:
    //   1. Non-stub rows first (is_stub ASC — false < true in Postgres). Stubs are
    //      pull-tier placeholders awaiting hydrate; they shouldn't outrank
    //      fully-loaded apps in the dashboard.
    //   2. Last-edited first, branch-aware:
    //      - branchId + non-workflow → appVersions.updatedAt (per-branch edit
    //        timestamp). The alias comes from applyAppVersionsJoin.
    //      - branchId absent / workflows → apps.updatedAt (bumped by the AppVersion
    //        afterUpdate subscriber + the child-write triggers). Stubs only exist
    //        in git-enabled workspaces, where the dashboard always supplies a
    //        branchId (header or default-branch fallback), so this case has no
    //        stubs to worry about.
    //   3. apps.createdAt — deterministic tiebreaker.
    //
    // TypeORM accepts `appVersions.<col>` only because `appVersions` is a real
    // entity-mapped join. Derived tables / subquery aliases break the pagination
    // wrapper, so we keep this in plain entity terms.
    // Only reference the `appVersions` alias when the caller signals it will add
    // the INNER JOIN via applyAppVersionsJoin (_skipBranchScope=true). Without
    // that join, ordering by appVersions columns triggers PostgreSQL error 42P01
    // ("missing FROM-clause entry for table appversions").
    if (branchId && _skipBranchScope) {
      viewableAppsQb
        .orderBy('appVersions.isStub', 'ASC')
        .addOrderBy('appVersions.updatedAt', 'DESC')
        .addOrderBy('apps.createdAt', 'DESC');
    } else {
      viewableAppsQb.orderBy('apps.updatedAt', 'DESC').addOrderBy('apps.createdAt', 'DESC');
    }

    if (this.isSuperAdmin(user)) {
      return viewableAppsQb;
    }

    const viewableApps = this.calculateViewableFrontEndApps(userAppPermissions as unknown as UserAppsPermissions);

    switch (type) {
      // Modules are now permission-scoped (H1): filter to the user's editable ∪ viewable ∪ owned
      // module ids, exactly like front-end apps. Previously modules were returned unfiltered.
      case APP_TYPES.MODULE:
        if (context === 'picker') {
          return this.addPickerModulesFilter(viewableAppsQb, userAppPermissions as unknown as UserAppsPermissions);
        }
        // Modules support hide-from-dashboard on Edit groups (#5135) — use dedicated helpers
        // that treat editable ids the same as viewable ids for hiding purposes.
        return this.addViewableModulesFilter(
          viewableAppsQb,
          userAppPermissions as unknown as UserAppsPermissions,
          this.calculateViewableModules(userAppPermissions as unknown as UserAppsPermissions)
        );
      case APP_TYPES.FRONT_END:
      default:
        return this.addViewableFrontEndAppsFilter(
          viewableAppsQb,
          userAppPermissions as unknown as UserAppsPermissions,
          viewableApps
        );
    }
  }

  private calculateViewableFrontEndApps(userAppPermissions: UserAppsPermissions): string[] {
    const hiddenNonEditable = userAppPermissions.hiddenAppsId.filter(
      (id) => !userAppPermissions.editableAppsId.includes(id)
    );

    const explicitVisibleApps = Array.from(
      new Set([...userAppPermissions.editableAppsId, ...userAppPermissions.viewableAppsId])
    );

    // hideAll => strict allow-list mode (explicit grants only)
    if (userAppPermissions.hideAll) {
      return [null, ...explicitVisibleApps];
    }

    // normal mode => editable always visible, viewable minus hidden (non-editable)
    return [
      null,
      ...Array.from(
        new Set([
          ...userAppPermissions.editableAppsId,
          ...userAppPermissions.viewableAppsId.filter((id) => !hiddenNonEditable.includes(id)),
        ])
      ),
    ];
  }

  private addViewableFrontEndAppsFilter(
    query: SelectQueryBuilder<AppBase>,
    userAppPermissions: UserAppsPermissions,
    viewableApps: string[]
  ): SelectQueryBuilder<AppBase> {
    const { isAllEditable, isAllViewable, hideAll } = userAppPermissions;
    const { hiddenAppsId } = userAppPermissions;

    if (isAllEditable) {
      // Builder with "all apps editable" — still respect hideFromDashboard settings.
      if (hideAll) {
        // All apps hidden from dashboard; none should appear.
        query.andWhere('1 = 0');
      } else if (hiddenAppsId.length > 0) {
        query.andWhere('apps.id NOT IN (:...hiddenApps)', { hiddenApps: hiddenAppsId });
      }
      return query;
    }

    if ((isAllViewable && hideAll) || (!isAllViewable && !hideAll) || (!isAllViewable && hideAll)) {
      query.andWhere('apps.id IN (:...viewableApps)', {
        viewableApps,
      });
      return query;
    }

    const hiddenApps = hiddenAppsId.filter((id) => !userAppPermissions.editableAppsId.includes(id));
    if (!hideAll && isAllViewable && hiddenApps.length > 0) {
      query.andWhere('apps.id NOT IN (:...hiddenApps)', {
        hiddenApps,
      });
    }

    return query;
  }

  /**
   * Picker context: include hidden modules (hide_from_dashboard is irrelevant for the picker).
   * Still intersects with the user's permitted module sets — never returns unfiltered.
   * isAllEditable || isAllViewable → no id filter (user can see all modules in the org).
   * Otherwise → apps.id IN (editableAppsId ∪ viewableAppsId).
   */
  private addPickerModulesFilter(
    query: SelectQueryBuilder<AppBase>,
    userModulePermissions: UserAppsPermissions
  ): SelectQueryBuilder<AppBase> {
    const { isAllEditable, isAllViewable, editableAppsId, viewableAppsId } = userModulePermissions;

    if (isAllEditable || isAllViewable) {
      // User can access all modules — no id restriction needed.
      return query;
    }

    const viewableModules = Array.from(new Set([...editableAppsId, ...viewableAppsId]));

    if (viewableModules.length === 0) {
      query.andWhere('1 = 0'); // user has no module access
      return query;
    }

    query.andWhere('apps.id IN (:...viewableModules)', { viewableModules });
    return query;
  }

  /**
   * Modules support hide-from-dashboard on Edit groups (#5135 / DEV-63).
   * Unlike front-end apps, editable module ids are subject to hiding — a builder-role
   * member can be hidden from the dashboard while still having URL + builder access.
   *
   * hideAll → everything hidden (no id in the whitelist).
   * else    → union of editable ∪ viewable, minus hidden ids.
   */
  private calculateViewableModules(userModulePermissions: UserAppsPermissions): string[] {
    const { ownedAppsId } = userModulePermissions;
    // Owner exemption is absolute: a creator always sees their own module on the dashboard,
    // even under hideAll or a hide-from-dashboard group containing the module.
    if (userModulePermissions.hideAll) {
      // Everything hidden except owned; [null] keeps the IN-clause valid when nothing is owned.
      return [null, ...ownedAppsId];
    }
    const allPermittedIds = Array.from(
      new Set([...userModulePermissions.editableAppsId, ...userModulePermissions.viewableAppsId])
    );
    return [
      null,
      ...allPermittedIds.filter((id) => !userModulePermissions.hiddenAppsId.includes(id) || ownedAppsId.includes(id)),
    ];
  }

  private addViewableModulesFilter(
    query: SelectQueryBuilder<AppBase>,
    userModulePermissions: UserAppsPermissions,
    viewableModules: string[]
  ): SelectQueryBuilder<AppBase> {
    const { isAllEditable, isAllViewable, hideAll, hiddenAppsId } = userModulePermissions;

    // "All modules" grant with no per-module hides — no restriction needed.
    if ((isAllEditable || isAllViewable) && !hideAll && hiddenAppsId.length === 0) {
      return query;
    }

    // "All modules" grant but some specific modules are hidden — exclude them (including
    // edit-via-group ones, unlike the apps filter which exempts editable ids). Owned modules
    // are always exempt: a creator never loses their own module from the dashboard.
    if ((isAllEditable || isAllViewable) && !hideAll && hiddenAppsId.length > 0) {
      const { ownedAppsId } = userModulePermissions;
      const hiddenExceptOwned = hiddenAppsId.filter((id) => !ownedAppsId.includes(id));
      if (hiddenExceptOwned.length > 0) {
        query.andWhere('apps.id NOT IN (:...hiddenExceptOwned)', { hiddenExceptOwned });
      }
      return query;
    }

    // All other cases (hideAll, or no isAll grant): whitelist of permitted & visible modules.
    query.andWhere('apps.id IN (:...viewableModules)', { viewableModules });
    return query;
  }

  protected isSuperAdmin(user: User) {
    return !!(user?.userType === USER_TYPE.INSTANCE);
  }

  async count(user: User, searchKey, type: APP_TYPES, branchId?: string): Promise<number> {
    const resourceType = PERMISSION_RESOURCE_BY_APP_TYPE[type] ?? DEFAULT_PERMISSION_RESOURCE;
    const userPermission = await this.abilityService.resourceActionsPermission(user, {
      resources: [{ resource: resourceType }],
      organizationId: user.organizationId,
    });
    return this.viewableAppsQueryUsingPermissions(
      user,
      userPermission[resourceType],
      this.appRepository.manager,
      searchKey,
      undefined,
      type,
      branchId
    ).getCount();
  }

  // Dashboard v2 reuses the v1 root-list visibility rule (incl. EE override) as an id list.
  // Membership is unordered. Module version joins can repeat IDs, so retain the deduplication of getMany().
  async findVisibleAppIds(
    user: User,
    type: APP_TYPES,
    permissions: UserPermissions,
    manager: EntityManager
  ): Promise<string[]> {
    const resourceType = PERMISSION_RESOURCE_BY_APP_TYPE[type] ?? DEFAULT_PERMISSION_RESOURCE;
    const apps = await this.viewableAppsQueryUsingPermissions(
      user,
      permissions[resourceType],
      manager,
      undefined,
      ['id'],
      type
    )
      .select('apps.id', 'id')
      .orderBy()
      .getRawMany<{ id: string }>();
    return [...new Set(apps.map((app) => app.id))];
  }

  mergeDefaultComponentData(pages) {
    return pages.map((page) => ({
      ...page,
      components: this.buildComponentMetaDefinition(page.components),
    }));
  }

  public buildComponentMetaDefinition(components = {}) {
    for (const componentId in components) {
      const currentComponentData = components[componentId];

      const componentMeta = cloneDeep(
        componentTypes.find((comp) => currentComponentData.component.component === comp.component)
      );

      const mergedDefinition = {
        // ...componentMeta.definition,
        properties: dropNewContainerDefaults(
          currentComponentData?.component?.component,
          mergeWith(
            componentMeta.definition.properties,
            currentComponentData?.component?.definition?.properties,
            (objValue, srcValue) => {
              if (['Table', 'KeyValuePair'].includes(currentComponentData?.component?.component) && isArray(objValue)) {
                // Stored array wins: merging it with the widget defaults leaks default entries back in
                if (isArray(srcValue)) return srcValue;
                // Older apps can persist the array as an object keyed by index
                if (isPlainObject(srcValue)) return Object.values(srcValue);
                // Anything else (an fx expression, for instance) is left to lodash, which replaces it wholesale
              } else if (
                [
                  'DropdownV2',
                  'MultiselectV2',
                  'PopoverMenu',
                  'Steps',
                  'Tabs',
                  'RadioButtonV2',
                  'Tags',
                  'TagsInput',
                  'TreeSelect',
                  'Cascader',
                  'Navigation',
                  'ButtonGroupV2',
                ].includes(currentComponentData?.component?.component) &&
                isArray(objValue)
              ) {
                return isArray(srcValue) ? srcValue : Object.values(srcValue);
              }
            }
          ),
          currentComponentData?.component?.definition?.properties
        ),
        styles: merge(componentMeta.definition.styles, currentComponentData?.component.definition.styles),
        generalStyles: merge(
          componentMeta.definition.generalStyles,
          currentComponentData?.component.definition.generalStyles
        ),
        validation: merge(componentMeta.definition.validation, currentComponentData?.component.definition.validation),
        others: merge(componentMeta.definition.others, currentComponentData?.component.definition.others),
        general: merge(componentMeta.definition.general, currentComponentData?.component.definition.general),
      };

      const mergedComponent = {
        component: {
          ...componentMeta,
          ...currentComponentData.component,
        },
        layouts: {
          ...currentComponentData.layouts,
        },
        withDefaultChildren: componentMeta.withDefaultChildren ?? false,
      };

      mergedComponent.component.definition = mergedDefinition;

      components[componentId] = mergedComponent;
    }

    return components;
  }

  async fetchModules(app: App, allVersions: boolean = false, versionId: string): Promise<any[]> {
    return skipAppEditingVersionHydration.run(true, async () => {
      const versionToLoadId = versionId || app.currentVersionId || (app as any).editingVersion?.id;
      if (!versionToLoadId && !allVersions) return [];

      const manager = getConnectionInstance().manager;

      const moduleComponents = await manager
        .createQueryBuilder(Component, 'component')
        .leftJoinAndSelect(Page, 'page', 'page.id = component.page_id')
        .leftJoinAndSelect(AppVersion, 'app_version', 'app_version.id = page.app_version_id')
        .leftJoinAndSelect(App, 'app', 'app.id = app_version.app_id')
        .andWhere(
          `component.type = :module ${allVersions ? '' : 'AND app_version.id = :appVersionId'} AND app.id = :appId`,
          {
            module: 'ModuleViewer',
            appVersionId: versionToLoadId,
            appId: app.id,
          }
        )
        .getMany();

      // A ModuleViewer saved without a module (properties {}) has nothing to load; reading its moduleAppId failed the
      // whole app load with a 500 (QA DVRL-1).
      const moduleAppIds = moduleComponents
        .map((moduleComponent) => moduleComponent.properties?.moduleAppId?.value)
        .filter(Boolean);
      if (moduleAppIds.length === 0) return [];

      const modules = await manager
        .createQueryBuilder(App, 'app')
        .where('app.co_relation_id IN (:...moduleAppIds)', { moduleAppIds })
        .andWhere('app.organization_id = :organizationId', { organizationId: app.organizationId })
        .andWhere('app.type = :moduleType', { moduleType: APP_TYPES.MODULE })
        .distinct(true)
        .getMany();
      if (modules.length === 0) return [];

      // TWO independent rows per module, resolved in bulk (keep SEPARATE):
      //   (1) editingVersion: latest non-branch non-stub VERSION row (the row the editor loads).
      //   (2) metadata source: git-on => latest DRAFT on target branch; git-off => latest
      //       row on the default branch (the DRAFT version row may be absent).
      // 1 getDetails lookup + 2 bulk DISTINCT ON queries, keyed per module.
      const moduleIds = modules.map((m) => m.id);
      const parentBranchId = app.editingVersion?.branchId ?? null;

      // (0) Git-sync state + default branch, resolved once (not per module) via the
      // central util. Git-state is NOT inferred from default-branch presence — every
      // org has a default branch now, so that heuristic would always read as enabled.
      const { isEnabled: gitEnabled, options: gitOptions } = await this.gitSyncConfigsUtilService.getDetails(
        app.organizationId
      );
      const defaultBranchId = gitOptions.defaultBranch?.id ?? null;

      // (1a) Branch-row preference: latest non-stub row on parentBranchId per module.
      //      When set, the module uses this row and skips fallback + overlay + the no-DRAFT throw.
      let branchMap = new Map<string, AppVersion>();
      if (parentBranchId) {
        const branchRows = await manager
          .createQueryBuilder(AppVersion, 'av')
          .distinctOn(['av.appId'])
          .where('av.appId IN (:...moduleIds)', { moduleIds })
          .andWhere('av.branchId = :parentBranchId', { parentBranchId })
          .andWhere('av.isStub = false')
          .orderBy('av.appId', 'ASC')
          .addOrderBy('av.updatedAt', 'DESC')
          .getMany();
        branchMap = new Map(branchRows.map((v) => [v.appId, v]));
      }

      // (1b) editingVersion fallback: latest non-branch non-stub row per module (updatedAt DESC).
      const editingRows = await manager
        .createQueryBuilder(AppVersion, 'av')
        .distinctOn(['av.appId'])
        .where('av.appId IN (:...moduleIds)', { moduleIds })
        .andWhere('av.versionType != :branchType', { branchType: AppVersionType.BRANCH })
        .andWhere('av.isStub = false')
        .orderBy('av.appId', 'ASC')
        .addOrderBy('av.updatedAt', 'DESC')
        .getMany();
      const editingMap = new Map(editingRows.map((v) => [v.appId, v]));

      // (2) metadata source row per module. Stubs carry only placeholder metadata, so
      // they never drive the source.
      const metaQb = manager
        .createQueryBuilder(AppVersion, 'av')
        .distinctOn(['av.appId'])
        .where('av.appId IN (:...moduleIds)', { moduleIds })
        .andWhere('av.isStub = false')
        .orderBy('av.appId', 'ASC');
      // A branch in scope → that branch's row; otherwise the default branch, where every
      // non-stub row carries the same metadata. Read from any non-stub row — no status /
      // git-on-off branching.
      const metaTargetBranchId = parentBranchId ?? defaultBranchId;
      if (metaTargetBranchId) {
        metaQb
          .andWhere(onBranch('av.branch_id', 'metaTargetBranchId'), { metaTargetBranchId })
          .addOrderBy(nullBranchLast('av.branch_id'), 'ASC');
      }
      metaQb.addOrderBy('av.updatedAt', 'DESC');
      const metaRows = await metaQb.getMany();
      const metaMap = new Map(metaRows.map((v) => [v.appId, v]));

      for (const moduleApp of modules as any[]) {
        // (1) Branch-row preference + early return: parent viewed on a branch and module has a
        //     branch row → use it, skip fallback + overlay + the no-DRAFT throw.
        if (parentBranchId && branchMap.has(moduleApp.id)) {
          const bv = branchMap.get(moduleApp.id);
          moduleApp.editingVersion = bv;
          moduleApp.appVersions = [bv];
          continue;
        }

        const ev = editingMap.get(moduleApp.id);
        if (ev) {
          moduleApp.editingVersion = ev;
          moduleApp.appVersions = [ev];
        } else if (!gitEnabled) {
          // git-off: no editing row → mark stub
          moduleApp.isStub = true;
        }
        // git-on with no editingVersion: leave as-is

        const meta = metaMap.get(moduleApp.id);
        if (gitEnabled && !meta && parentBranchId) {
          throw new BadRequestException(`No DRAFT version found for app ${moduleApp.id} on branch ${parentBranchId}.`);
        }
        if (meta) {
          // apps.name/slug/icon/isPublic are NULL for modules (metadata on app_versions).
          if (meta.appName != null) moduleApp.name = meta.appName;
          if (meta.slug != null) moduleApp.slug = meta.slug;
          if (meta.icon != null) moduleApp.icon = meta.icon;
          if (meta.isPublic != null) moduleApp.isPublic = meta.isPublic;
        }
      }

      return modules;
    });
  }
  async findAllOrganizationApps(organizationId: string): Promise<WorkspaceAppsResponseDto[]> {
    const defaultBranchId =
      (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;
    return await this.appRepository.findAllOrganizationApps(organizationId, defaultBranchId);
  }

  // versionId narrows to one version's data queries (e.g. promote must only ever consider the
  // version being promoted, never a sibling/abandoned draft's stale references) — optional because
  // every other caller here (git-sync export, External API export) legitimately wants every version
  // the app has ever had.
  async findTooljetDbTables(appId: string, versionId?: string): Promise<{ table_id: string }[]> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const query = manager
        .createQueryBuilder(DataQuery, 'data_queries')
        .innerJoin(DataSource, 'data_sources', 'data_queries.data_source_id = data_sources.id')
        .innerJoin(AppVersion, 'app_versions', 'app_versions.id = data_queries.app_version_id')
        .where('app_versions.app_id = :appId', { appId })
        .andWhere('data_sources.kind = :kind', { kind: 'tooljetdb' });
      if (versionId) query.andWhere('app_versions.id = :versionId', { versionId });
      const tooljetDbDataQueries = await query.getMany();

      const uniqTableIds = new Set();
      tooljetDbDataQueries.forEach((dq) => {
        if (dq.options?.operation === 'join_tables') {
          // The primary table is only in join_table.from.name — no top-level table_id for join queries
          const fromName = dq.options?.join_table?.from?.name;
          if (fromName) uniqTableIds.add(fromName);

          const joinOptions = dq.options?.join_table?.joins ?? [];
          (joinOptions || []).forEach((join) => {
            const { table, conditions } = join;
            if (table) uniqTableIds.add(table);
            conditions?.conditionsList?.forEach((condition) => {
              const { leftField, rightField } = condition;
              if (leftField?.table) {
                uniqTableIds.add(leftField?.table);
              }
              if (rightField?.table) {
                uniqTableIds.add(rightField?.table);
              }
            });
          });
        }
        if (dq.options.table_id) uniqTableIds.add(dq.options.table_id);
      });

      // A join_table ref's `.name` field is misleadingly named — it holds a table id like
      // everything else here — but keep this guard: a malformed non-uuid value would otherwise
      // throw a Postgres cast error on the IN clause below.
      const ids = [...uniqTableIds].filter((id): id is string => isUUID(id));
      const live: { id: string }[] = ids.length
        ? await manager
            .createQueryBuilder(InternalTable, 'it')
            .select('it.id', 'id')
            .where('it.id IN (:...ids)', { ids })
            .andWhere('it.deleted_at IS NULL')
            .getRawMany()
        : [];
      const tableIds = new Set(live.map(({ id }) => id));

      // SQL-mode queries name tables, not ids; each is resolved on its own version's branch, as the query runner does.
      const sqlQueries = tooljetDbDataQueries.filter((dq) => tableNamesInSqlQuery(dq.options).length);
      if (sqlQueries.length) {
        const app = await manager.findOneOrFail(App, { where: { id: appId }, select: ['organizationId', 'type'] });
        const versions = await manager.find(AppVersion, { where: { appId }, select: ['id', 'branchId'] });
        const namesByBranch = new Map<string | null, Set<string>>();
        for (const dq of sqlQueries) {
          // Workflows run on the default branch, whatever branch the version is on.
          const branchId =
            app.type === APP_TYPES.WORKFLOW
              ? null
              : (versions.find((version) => version.id === dq.appVersionId)?.branchId ?? null);
          const names = namesByBranch.get(branchId) ?? new Set<string>();
          tableNamesInSqlQuery(dq.options).forEach((name) => names.add(name));
          namesByBranch.set(branchId, names);
        }
        for (const [branchId, names] of namesByBranch) {
          const found = await findTableIdsByName(manager, app.organizationId, [...names], branchId);
          found.forEach((id) => tableIds.add(id));
        }
      }

      return [...tableIds].map((id) => ({ table_id: id }));
    });
  }

  /**
   * Resolves each co_relation_id to its app's slug + currentVersionId, scoped to the org
   * (and branch, when provided). Used to build the `linkedApps` side-table for "go to app"
   * references — an entry lets the frontend build /applications/{slug}; an absent entry
   * signals the target app no longer exists in this workspace.
   *
   * Multiple app rows can share one co_relation_id: git-sync branch rows by design, and
   * legacy duplicate imports (pre conflict-check) in plain workspaces. The ORDER BY +
   * first-wins loop makes the pick deterministic: prefer a released row, then the most
   * recently updated, then lowest id.
   */
  async findAppDataByCorelationIds(
    coRelationIds: string[],
    organizationId: string,
    branchId?: string,
    manager?: EntityManager
  ): Promise<Map<string, { slug: string | null; currentVersionId: string | null }>> {
    const ids = Array.from(new Set((coRelationIds || []).filter(Boolean)));
    if (ids.length === 0) return new Map();

    // Single read-only statement — no transaction needed.
    const mgr = manager ?? getConnectionInstance().manager;

    const releasedJoin = branchId
      ? `released.id = app.currentVersionId AND ${appVersionOnBranch('released', 'branchId')}`
      : 'released.id = app.currentVersionId';
    const avJoin = branchId
      ? `av.appId = app.id AND av.slug IS NOT NULL AND ${appVersionOnBranch('av', 'branchId')}`
      : 'av.appId = app.id AND av.slug IS NOT NULL';

    const qb = mgr
      .createQueryBuilder(App, 'app')
      .leftJoin(AppVersion, 'released', releasedJoin, branchId ? { branchId } : undefined)
      .leftJoin(AppVersion, 'av', avJoin, branchId ? { branchId } : undefined)
      .where('app.co_relation_id IN (:...ids)', { ids })
      .andWhere('app.organizationId = :organizationId', { organizationId })
      .select('app.co_relation_id', 'coRelationId')
      .addSelect('app.currentVersionId', 'currentVersionId')
      .addSelect('COALESCE(released.slug, MIN(av.slug))', 'slug')
      .groupBy('app.id')
      .addGroupBy('app.co_relation_id')
      .addGroupBy('app.currentVersionId')
      .addGroupBy('released.slug')
      // Deterministic winner among rows sharing a co_relation_id (git branch rows,
      // legacy duplicate imports): released row first, then newest, then lowest id.
      .orderBy('CASE WHEN app.current_version_id IS NULL THEN 1 ELSE 0 END', 'ASC')
      .addOrderBy('app.updated_at', 'DESC')
      .addOrderBy('app.id', 'ASC');

    if (branchId) {
      qb.andWhere((sub) => {
        const exists = sub
          .subQuery()
          .select('1')
          .from(AppVersion, 'scope')
          .where('scope.appId = app.id')
          .andWhere(appVersionOnBranch('scope', 'branchId'), { branchId })
          .getQuery();
        return 'EXISTS ' + exists;
      });
    }

    const rows = await qb.getRawMany<{
      coRelationId: string;
      slug: string | null;
      currentVersionId: string | null;
    }>();
    const result = new Map<string, { slug: string | null; currentVersionId: string | null }>();
    for (const row of rows) {
      // Rows arrive best-first (see ORDER BY) — keep the first per co_relation_id.
      if (result.has(row.coRelationId)) continue;
      result.set(row.coRelationId, {
        slug: row.slug ?? null,
        currentVersionId: row.currentVersionId ?? null,
      });
    }
    return result;
  }

  /**
   * Side-table builder for app-load responses.
   * Scans pages and event handlers, collects every referenced target-app `co_relation_id`,
   * returns a flat map keyed by correlationId with `{ slug, currentVersionId }` for each.
   *
   * Entries are only present for ids whose app row exists in this organization. The
   * frontend uses an absent entry as the "target deleted" signal, and a present entry
   * with null `currentVersionId` as the "target has no released version" signal.
   *
   * `branchId` may be a lazy provider — it is only awaited when the response actually
   * references linked apps, so zero-link app loads (the common case) never pay for a
   * branch lookup.
   */
  async collectLinkedAppsForResponse(
    pages: any[],
    events: any[],
    organizationId: string,
    branchId?: string | (() => Promise<string | undefined>),
    manager?: EntityManager
  ): Promise<Record<string, { slug: string | null; currentVersionId: string | null }>> {
    const ids = new Set<string>();
    for (const p of pages || []) {
      if (p?.type === 'app' && p?.targetCorelationId) ids.add(p.targetCorelationId);
    }
    for (const e of events || []) {
      if (e?.event?.actionId === 'go-to-app' && e?.event?.correlationId) ids.add(e.event.correlationId);
    }
    if (ids.size === 0) return {};

    const resolvedBranchId = typeof branchId === 'function' ? await branchId() : branchId;
    const meta = await this.findAppDataByCorelationIds(Array.from(ids), organizationId, resolvedBranchId, manager);

    const result: Record<string, { slug: string | null; currentVersionId: string | null }> = {};
    for (const [id, info] of meta) {
      result[id] = { slug: info.slug, currentVersionId: info.currentVersionId };
    }
    return result;
  }

  async findByAppName(name: string, organizationId: string): Promise<App> {
    const defaultBranchId =
      (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;
    return this.appRepository.findByAppName(name, organizationId, defaultBranchId);
  }

  async findByAppId(appId: string, manager?: EntityManager): Promise<App> {
    return dbTransactionWrap((manager: EntityManager) => {
      return this.appRepository.findByAppId(appId, manager);
    }, manager);
  }

  /**
   * Determines if the editor should be frozen based on version status, type, and git configuration.
   * Workspace-level git sync replaced the per-app allowEditing toggle — branching alone now
   * decides whether default-branch VERSION rows are frozen.
   */
  shouldFreezeEditor(editingVersion: AppVersion, orgGit: any): boolean {
    if (editingVersion?.status === AppVersionStatus.PUBLISHED) return true;

    if (editingVersion?.versionType === AppVersionType.VERSION) {
      if (editingVersion?.status !== AppVersionStatus.DRAFT) return true;
      // Pre-git (unsynced) apps/modules are not tracked in git yet — allow editing on default branch
      if (editingVersion?.isSynced === false) return false;
      if (orgGit?.isBranchingEnabled) return true;
    }

    return false;
  }

  async checkModuleInUseByApps(moduleApp: App, manager: EntityManager, branchId?: string): Promise<void> {
    if (!moduleApp?.co_relation_id) return;
    try {
      // co_relation_id = stable module identity across branches AND git-cloned workspaces.
      // The delete only removes the module's version on the current branch, so only consumers
      // on THAT branch would break — scope the check to branchId to match (this also pins the
      // workspace, since a branch belongs to one). Without it the check swept every branch and
      // every git-cloned workspace. Fall back to organizationId when no branch is in play.
      // app.name is the legacy name column — NULL for apps created/pulled after names moved to
      // app_versions — so read the branch-scoped app_versions.app_name (its NULL dropped only
      // older apps, listing stale names and silently skipping newer consumers). Self-ref
      // excluded so a module can reference itself without blocking its own deletion.
      const query = manager
        .createQueryBuilder(Component, 'component')
        .innerJoin('component.page', 'page')
        .innerJoin('page.appVersion', 'appVersion')
        .innerJoin(App, 'app', 'app.id = appVersion.appId')
        .select('DISTINCT COALESCE(appVersion.app_name, app.name)', 'appName')
        .where('component.type = :type', { type: 'ModuleViewer' })
        .andWhere(`(component.properties::jsonb -> 'moduleAppId' ->> 'value') = :coRel`, {
          coRel: moduleApp.co_relation_id,
        })
        .andWhere('app.id != :selfId', { selfId: moduleApp.id });

      if (branchId) {
        query.andWhere('appVersion.branchId = :branchId', { branchId });
      } else {
        query.andWhere('app.organizationId = :orgId', { orgId: moduleApp.organizationId });
      }

      const consumingApps = await query.getRawMany();

      const appNames = consumingApps.map((r) => r.appName).filter(Boolean);
      if (appNames.length > 0) {
        throw new BadRequestException(`Cannot delete this module.\nUsed by:\n${appNames.join('\n')}`);
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Failed to check if module is in use', error?.stack || error);
      throw new BadRequestException('Failed to validate module references');
    }
  }

  /** Twin of checkModuleInUseByApps, scoped the same way, naming the consuming apps for workflow-node DataQuery references. */
  async checkWorkflowInUseByApps(workflowApp: App, manager: EntityManager, branchId?: string): Promise<void> {
    if (!workflowApp?.co_relation_id) return;
    try {
      // Self-ref excluded so a workflow can reference itself without blocking its own
      // deletion — mirrors checkModuleInUseByApps.
      const query = manager
        .createQueryBuilder(DataQuery, 'dq')
        .innerJoin('dq.dataSource', 'dataSource')
        .innerJoin('dq.appVersion', 'appVersion')
        .innerJoin(App, 'app', 'app.id = appVersion.appId')
        .select('DISTINCT COALESCE(appVersion.app_name, app.name)', 'appName')
        .where('dataSource.kind = :kind', { kind: 'workflows' })
        .andWhere(`COALESCE(dq.options::jsonb ->> 'workflowId', dq.options::jsonb ->> 'workflow_id') IN (:...ids)`, {
          ids: [workflowApp.id, workflowApp.co_relation_id],
        })
        .andWhere('app.id != :selfId', { selfId: workflowApp.id });

      if (branchId) {
        query.andWhere('appVersion.branchId = :branchId', { branchId });
      } else {
        query.andWhere('app.organizationId = :orgId', { orgId: workflowApp.organizationId });
      }

      const consumingApps = await query.getRawMany();

      const appNames = consumingApps.map((r) => r.appName).filter(Boolean);
      if (appNames.length > 0) {
        throw new BadRequestException(
          `Cannot delete workflow "${workflowApp.name}" — it is referenced by: ${appNames.join(', ')}. Remove the workflow queries before deleting.`
        );
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Failed to check if workflow is in use', error?.stack || error);
      throw new BadRequestException('Failed to validate workflow references');
    }
  }

  async checkModulesReleasedInApp(versionId: string, organizationId: string, manager: EntityManager): Promise<void> {
    try {
      // Every ModuleViewer's resolved row must be the module's released version.
      // Modules not consumed by this version may stay in draft — only the in-use set
      // is checked here (resolveAllModuleViewersForVersion scopes to versionId's components).
      // Block on:
      //   no-row             — module unusable
      //   orphan-fallback    — UUID pin matched no row; runtime drifts
      //   unpinned-fallback  — empty pin; runtime drifts
      //   pin-hit + DRAFT    — pinned directly at editing draft
      //   pin-hit + module never released (moduleCurrentVersionId null)
      //   pin-hit + pin != module's current_version_id
      const defaultBranchId =
        (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;
      const resolved = await resolveAllModuleViewersForVersion(manager, versionId, organizationId, defaultBranchId);
      const offenders = resolved.filter((v) => {
        if (v.matchKind === 'no-row' || v.matchKind === 'orphan-fallback' || v.matchKind === 'unpinned-fallback') {
          return true;
        }
        if (!v.resolved) return true;
        if (v.resolved.status === AppVersionStatus.DRAFT) return true;
        if (!v.resolved.moduleCurrentVersionId) return true;
        return v.resolved.moduleCurrentVersionId !== v.resolved.rowId;
      });

      if (offenders.length > 0) {
        const seen = new Set<string>();
        const unique: ResolvedModuleViewer[] = [];
        for (const o of offenders) {
          // componentId tiebreaker — prevents malformed components collapsing to one bucket.
          const key = o.moduleName ?? (o.moduleAppCoRel || o.componentId);
          if (seen.has(key)) continue;
          seen.add(key);
          unique.push(o);
        }
        const formatEntry = (m: ResolvedModuleViewer) => {
          const name = m.moduleName ?? 'unknown module';
          if (m.matchKind === 'no-row') {
            return `Module "${name}" has no saved version yet. Save and release the module first.`;
          }
          if (m.matchKind === 'orphan-fallback') {
            return `Module "${name}" pin is invalid. Pin a released version.`;
          }
          if (m.matchKind === 'unpinned-fallback') {
            return `Module "${name}" has active draft pinned. Pin a released version.`;
          }
          // pin-hit branches.
          const versionName = m.resolved?.versionName ?? 'draft';
          if (m.resolved?.status === AppVersionStatus.DRAFT) {
            return `Module "${name}" version "${versionName}" is still in draft. Release the module first.`;
          }
          // Module never released OR pinned to non-released version.
          return `Module "${name}" version "${versionName}" is not released. Release the module first.`;
        };
        const moduleList = unique.map(formatEntry).join(' ');
        const message =
          unique.length === 1
            ? `Release blocked - ${formatEntry(unique[0])}`
            : `Release blocked - ${unique.length} modules need attention. ${moduleList}`;
        throw new BadRequestException({
          message: { error: message, details: moduleList },
        });
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Failed to check module release state', error?.stack || error);
      throw new BadRequestException('Failed to validate module versions for release');
    }
  }

  // The gates and the library-pins endpoint read the same rows, so the dialog warns about exactly what the gates block.
  async getLibraryPinsForAppVersion(
    versionId: string,
    organizationId: string,
    manager: EntityManager
  ): Promise<LibraryPin[]> {
    // A malformed pin id matches nothing (consumerOptionUuidSql). Another workspace's library queries read as gone.
    const rows: LibraryPinRow[] = await manager.query(
      `SELECT dq.name AS "consumerQueryName",
              lq.name AS "libraryQueryName",
              lv.name AS "pinnedVersionName",
              lv.id AS "pinnedVersionId",
              ld.id AS "draftId", ld.name AS "draftName",
              rv.name AS "releasedVersionName", rv.id AS "releasedVersionId",
              pe.name AS "pinnedEnvironmentName",
              pe.priority AS "pinnedEnvironmentPriority"
         FROM data_queries dq
         JOIN data_sources ds ON ds.id = dq.data_source_id AND ds.kind = $3
         LEFT JOIN library_queries lq ON lq.id = ${consumerOptionUuidSql('libraryQueryId')} AND lq.organization_id = $2
         LEFT JOIN library_query_versions lv ON lv.id = ${consumerOptionUuidSql('libraryQueryVersionId')}
                                            AND lv.library_query_id = lq.id AND lv.deleted_at IS NULL
         LEFT JOIN library_query_drafts ld ON ld.id = ${consumerOptionUuidSql('libraryQueryVersionId')}
                                          AND ld.library_query_id = lq.id AND ld.deleted_at IS NULL
         LEFT JOIN app_environments pe ON pe.id = lv.current_environment_id
         LEFT JOIN library_query_states st ON st.library_query_id = lq.id
         LEFT JOIN library_query_versions rv ON rv.id = st.released_version_id AND rv.deleted_at IS NULL
        WHERE dq.app_version_id = $1
        ORDER BY dq.name`,
      [versionId, organizationId, LIBRARY_KIND]
    );
    return toLibraryPins(rows);
  }

  async checkLibraryQueriesReleasedInApp(
    versionId: string,
    organizationId: string,
    manager: EntityManager
  ): Promise<void> {
    // Every pin must be its query's Released version. Modules go through the same gate. A failed read is a server
    // error, not a block.
    if (!(await versionHasLibraryQueries(manager, versionId))) return;
    const block = libraryReleaseBlock(await this.getLibraryPinsForAppVersion(versionId, organizationId, manager));
    if (block) throw new BadRequestException({ message: block });
  }

  // Promote gate for apps and modules (direct pins only): every pinned library version must already be in the target
  // environment. Mirrors VersionUtilService.checkModulesPromotableToEnvironment.
  async checkLibraryQueriesPromotableToEnvironment(
    versionId: string,
    targetEnvironmentName: string,
    targetPriority: number,
    organizationId: string,
    manager: EntityManager
  ): Promise<void> {
    if (!(await versionHasLibraryQueries(manager, versionId))) return;
    const block = libraryPromoteBlock(
      await this.getLibraryPinsForAppVersion(versionId, organizationId, manager),
      targetEnvironmentName,
      targetPriority
    );
    if (block) throw new BadRequestException({ message: block });
  }

  // Auto-deploy runs both gates: one probe, one pin fetch.
  async getLibraryReleaseAndPromoteBlocks(
    versionId: string,
    organizationId: string,
    targetEnvironmentName: string,
    targetPriority: number,
    manager: EntityManager
  ): Promise<{ releaseBlock: LibraryGateBlock; promoteBlock: LibraryGateBlock }> {
    if (!(await versionHasLibraryQueries(manager, versionId))) return { releaseBlock: null, promoteBlock: null };
    const pins = await this.getLibraryPinsForAppVersion(versionId, organizationId, manager);
    return {
      releaseBlock: libraryReleaseBlock(pins),
      promoteBlock: libraryPromoteBlock(pins, targetEnvironmentName, targetPriority),
    };
  }

  // A pinned nested workflow must be released at that version. Unpinned queries run whatever is
  // released, so they pass; a sentinel can't survive the save gate and degrades to unpinned at run time.
  async checkWorkflowsReleasedInApp(versionId: string, organizationId: string, manager: EntityManager): Promise<void> {
    try {
      const defaultBranchId =
        (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;
      const refs = await resolveAllWorkflowRefsForVersion(manager, versionId, organizationId, defaultBranchId);
      if (refs.length === 0) return;

      const dataQueries = await manager.find(DataQuery, {
        where: { id: In(refs.map((r) => r.dataQueryId)) },
        select: ['id', 'options'],
      });
      const optionsByDataQueryId = new Map(dataQueries.map((dq) => [dq.id, dq.options]));

      const offenders = new Map<string, { name: string; versionName: string }>();
      for (const ref of refs) {
        const options = optionsByDataQueryId.get(ref.dataQueryId) ?? {};
        const { workflowVersionId: pin } = readWorkflowQueryRefs(options);
        if (!pin || pinIsDraftSentinel(pin)) continue;

        const resolved = await resolveWorkflowRef(manager, options, organizationId, defaultBranchId).catch(() => null);
        const [workflow] = await manager.query(
          `SELECT a.current_version_id AS "currentVersionId",
                  COALESCE(a.name, (
                    SELECT av.app_name FROM app_versions av
                    WHERE av.app_id = a.id AND av.app_name IS NOT NULL
                    ORDER BY av.created_at DESC LIMIT 1
                  )) AS "name"
           FROM apps a
           WHERE a.co_relation_id::text = $1 AND a.type = $2 AND a.organization_id = $3
           ORDER BY a.created_at ASC LIMIT 1`,
          [ref.workflowCoRel, APP_TYPES.WORKFLOW, organizationId]
        );
        if (resolved?.appVersionId && resolved.appVersionId === workflow?.currentVersionId) continue;

        const name = workflow?.name ?? 'unknown workflow';
        offenders.set(`${ref.workflowCoRel}:${pin}`, { name, versionName: pin });
      }
      if (offenders.size === 0) return;

      const workflows = [...offenders.values()];
      const formatEntry = ({ name, versionName }: { name: string; versionName: string }) =>
        `Workflow "${name}" version "${versionName}" is not released. Release the workflow first.`;
      const workflowList = workflows.map(formatEntry).join(' ');
      const [consumer] = await manager.query(
        `SELECT a.type FROM apps a JOIN app_versions av ON av.app_id = a.id WHERE av.id = $1`,
        [versionId]
      );
      throw new BadRequestException({
        message: {
          error:
            workflows.length === 1
              ? `Release blocked - ${formatEntry(workflows[0])}`
              : `Release blocked - ${workflows.length} workflows need attention. ${workflowList}`,
          details: workflowList,
          ...(consumer?.type === APP_TYPES.WORKFLOW && {
            code: 'NESTED_WORKFLOW_PINS_BLOCKED',
            action: 'release',
            workflows,
          }),
        },
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      console.error('Failed to check workflow release state', error?.stack || error);
      throw new BadRequestException('Failed to validate workflow versions for release');
    }
  }

  /**
   * Overlay name/slug/icon/isPublic from the right app_version row onto the App entity
   * in-memory so single-app reads (`getOne`, `getBySlug`, etc.) return the correct
   * user-facing metadata. Every type, including workflows, stores this metadata on
   * app_versions post-migration.
   *
   * Source resolution (mirrors AppsRepository.resolveMetadataVersion):
   *   1. Detect git-sync state via the default-branch lookup.
   *   2. Git enabled + branchId supplied → DRAFT row on that branch (throws if none).
   *   3. Git enabled + no branchId       → DRAFT row on the default branch.
   *   4. Git off                         → any version row (every row carries
   *                                        identical metadata).
   *
   * DRAFT scoping in the git-enabled cases matches the metadata-write path
   * (AppsUtilService.update writes the DRAFT branch row) so published/released
   * snapshots can't shadow the current metadata. Workflows always have branch_id
   * pinned to the org's default branch (Task 3.5), so they resolve through the
   * same default-branch DRAFT lookup as every other type.
   */
  async overlayAppMetadata(app: App, branchId?: string): Promise<void> {
    if (!app) return;

    return dbTransactionWrap(async (manager: EntityManager) => {
      const { options } = await this.gitSyncConfigsUtilService.getDetails(app.organizationId);
      const defaultBranchId = options.defaultBranch?.id;
      if (!defaultBranchId) return;

      const versionRepo = manager.getRepository(AppVersion);
      const isWorkflow = app.type === APP_TYPES.WORKFLOW;

      // Default-branch canonical row (used when no feature-branch row applies, below).
      // is_synced=true sorts first (the
      // authoritative row when git is on); git-off falls back to the latest such row.
      // This mirrors the DB metadata trigger's own canonical-row selection.
      //
      // The status=DRAFT requirement holds for regular apps (a published/released snapshot
      // must never shadow the current draft's metadata), but workflows aren't git-synced and
      // can be imported with every version PUBLISHED and no DRAFT at all (e.g. a workflow that
      // was released and never re-edited in its source workspace) — requiring DRAFT there would
      // leave name/slug/icon permanently blank. Workflows have only one branch's worth of
      // versions, so there's no published-shadowing-a-draft risk to guard against; match any
      // non-stub VERSION-type row regardless of status.
      const qb = versionRepo
        .createQueryBuilder('av')
        .where('av.app_id = :appId', { appId: app.id })
        .andWhere('av.branch_id = :branchId', { branchId: defaultBranchId })
        .andWhere('av.version_type = :versionType', { versionType: AppVersionType.VERSION })
        .andWhere('av.is_stub = false');
      if (!isWorkflow) {
        qb.andWhere('av.status = :status', { status: AppVersionStatus.DRAFT });
      }
      // A feature branch's own non-stub row wins: a rename there is written to that row only,
      // so reading the default branch first showed the old name. Mirrors
      // AppsRepository.resolveMetadataVersion so the guard overlay and this response agree.
      let source: AppVersion | null = null;
      if (branchId && branchId !== defaultBranchId) {
        source = await versionRepo
          .createQueryBuilder('av')
          .where('av.app_id = :appId', { appId: app.id })
          .andWhere('av.branch_id = :branchId', { branchId })
          .andWhere('av.is_stub = false')
          .orderBy('av.is_synced', 'DESC')
          .addOrderBy('av.updated_at', 'DESC')
          .select(['av.id', 'av.appName', 'av.slug', 'av.icon', 'av.isPublic'])
          .getOne();
      }

      // Fallback: the default-branch canonical row (e.g. the branch row is still a stub).
      if (!source) {
        source = await qb
          .orderBy('av.is_synced', 'DESC')
          .addOrderBy('av.updated_at', 'DESC')
          .select(['av.id', 'av.appName', 'av.slug', 'av.icon', 'av.isPublic'])
          .getOne();
      }

      if (!source) return;
      if (source.appName != null) app.name = source.appName;
      if (source.slug != null) app.slug = source.slug;
      if (source.icon != null) app.icon = source.icon;
      if (source.isPublic != null) app.isPublic = source.isPublic;
    });
  }
}
