import { QueryLibraryModule } from '@modules/query-library/module';
import { DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { App } from '@entities/app.entity';
import { ThemesModule } from '@modules/organization-themes/module';
import { FoldersModule } from '@modules/folders/module';
import { FolderAppsModule } from '@modules/folder-apps/module';
import { Page } from '@entities/page.entity';
import { EventHandler } from '@entities/event_handler.entity';
import { Organization } from '@entities/organization.entity';
import { OrganizationsModule } from '@modules/organizations/module';
import { Component } from '@entities/component.entity';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { OrganizationRepository } from '@modules/organizations/repository';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { VersionRepository } from '@modules/versions/repository';
import { AppsRepository } from './repository';
import { FeatureAbilityFactory } from './ability';
import { DataSourcesModule } from '@modules/data-sources/module';
import { AiModule } from '@modules/ai/module';
import { AppPermissionsModule } from '@modules/app-permissions/module';
import { AppHistoryModule } from '@modules/app-history/module';
import { RolesRepository } from '@modules/roles/repository';
import { UsersModule } from '@modules/users/module';
import { UserSessionRepository } from '@modules/session/repository';
import { UserRepository } from '@modules/users/repositories/repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { SubModule } from '@modules/app/sub-module';
import { OrganizationGitSyncRepository } from '@modules/git-sync/repository';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { DataQueriesModule } from '@modules/data-queries/module';
import { CodeModeSourceModule } from '@modules/code-mode-source/module';
@Module({})
export class AppsModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      AppsController,
      AppsControllerV2,
      AppWorkflowsControllerV2,
      AppReleasesControllerV2,
      ModuleReleasesControllerV2,
      WorkflowReleasesControllerV2,
      WorkflowController,
      AppsService,
      AppsUtilService,
      PageService,
      EventsService,
      ComponentsService,
      WorkflowService,
      AppImportExportService,
      PageHelperService,
      AppsSubscriber,
    } = await this.getProviders(configs, 'apps', [
      'controller',
      'apps.controller.v2',
      'app-workflows.controller.v2',
      'releases.controller.v2',
      'controllers/workflow.controller',
      'service',
      'util.service',
      'services/page.service',
      'services/event.service',
      'services/component.service',
      'services/workflow.service',
      'services/app-import-export.service',
      'services/page.util.service',
      'subscribers/apps.subscriber',
    ]);

    return this.cacheModule(cacheKey, {
      module: AppsModule,
      imports: [
        await QueryLibraryModule.register(configs),
        TypeOrmModule.forFeature([App, Page, EventHandler, Organization, Component]),
        await FolderAppsModule.register(configs),
        await ThemesModule.register(configs),
        await FoldersModule.register(configs),
        await OrganizationsModule.register(configs),
        await AppEnvironmentsModule.register(configs),
        await DataSourcesModule.register(configs),
        await AiModule.register(configs),
        await AppPermissionsModule.register(configs),
        await AppHistoryModule.register(configs),
        await UsersModule.register(configs),
        await GitSyncConfigsModule.register(configs),
        // Provides the EE query response cache, which the app-wide Clear uses.
        await DataQueriesModule.register(configs),
        await CodeModeSourceModule.register(configs),
      ],
      controllers: isMainImport
        ? [
            AppsController,
            AppsControllerV2,
            AppWorkflowsControllerV2,
            AppReleasesControllerV2,
            ModuleReleasesControllerV2,
            WorkflowReleasesControllerV2,
            WorkflowController,
          ]
        : [],
      providers: [
        AppsService,
        WorkflowService,
        VersionRepository,
        AppsRepository,
        OrganizationGitSyncRepository,
        PageService,
        EventsService,
        AppsUtilService,
        ComponentsService,
        PageHelperService,
        FeatureAbilityFactory,
        OrganizationRepository,
        AppsSubscriber,
        DataSourcesRepository,
        AppImportExportService,
        RolesRepository,
        UserSessionRepository,
        UserRepository,
        GroupPermissionsRepository,
      ],
      exports: [AppsUtilService, AppImportExportService],
    });
  }
}
