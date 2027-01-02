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
import { UserAppVersionStateRepository } from './repositories/user-app-version-state.repository';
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
import { APP_INTERCEPTOR } from '@nestjs/core';
import { DashboardActivityService } from './dashboard/activity.service';
import { DashboardActivityInterceptor } from './dashboard/activity.interceptor';
import { DashboardAppsController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { PinsController } from './dashboard/pins.controller';
import { PinsService } from './dashboard/pins.service';
import { DashboardBulkMoveController } from './dashboard/bulk-move.controller';
import { BulkMoveService } from './dashboard/bulk-move.service';
import { BulkDeleteService } from './dashboard/bulk-delete.service';
import { DashboardBulkFolderDeleteController } from './dashboard/bulk-folder-delete.controller';
import { BulkFolderDeleteService } from './dashboard/bulk-folder-delete.service';
import { DataSource } from 'typeorm';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CodeModeSourceModule } from '@modules/code-mode-source/module';
@Module({})
export class AppsModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      AppsController,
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
    const { GitSyncConfigsUtilService } = await this.getProviders(configs, 'git-sync-configs', ['util.service']);
    const { FolderAppsUtilService } = await this.getProviders(configs, 'folder-apps', ['util.service']);
    const { FoldersService } = await this.getProviders(configs, 'folders', ['service']);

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
            WorkflowController,
            DashboardAppsController,
            PinsController,
            DashboardBulkMoveController,
            DashboardBulkFolderDeleteController,
          ]
        : [],
      providers: [
        AppsService,
        WorkflowService,
        VersionRepository,
        AppsRepository,
        UserAppVersionStateRepository,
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
        DashboardActivityService,
        // Factory: the service is CE-only, but its deps must be the edition-resolved classes.
        {
          provide: DashboardService,
          useFactory: (dataSource, abilityService, appsUtilService, gitSyncConfigsUtilService) =>
            new DashboardService(dataSource, abilityService, appsUtilService, gitSyncConfigsUtilService),
          inject: [DataSource, AbilityService, AppsUtilService, GitSyncConfigsUtilService],
        },
        PinsService,
        {
          provide: BulkMoveService,
          useFactory: (dataSource, dashboardService, folderAppsUtilService) =>
            new BulkMoveService(dataSource, dashboardService, folderAppsUtilService),
          inject: [DataSource, DashboardService, FolderAppsUtilService],
        },
        {
          provide: BulkDeleteService,
          useFactory: (dashboardService, appsService, appsRepository, eventEmitter) =>
            new BulkDeleteService(dashboardService, appsService, appsRepository, eventEmitter),
          inject: [DashboardService, AppsService, AppsRepository, EventEmitter2],
        },
        {
          provide: BulkFolderDeleteService,
          useFactory: (dataSource, dashboardService, foldersService, bulkDeleteService, appsRepository) =>
            new BulkFolderDeleteService(
              dataSource,
              dashboardService,
              foldersService,
              bulkDeleteService,
              appsRepository
            ),
          inject: [DataSource, DashboardService, FoldersService, BulkDeleteService, AppsRepository],
        },
        ...(isMainImport ? [{ provide: APP_INTERCEPTOR, useClass: DashboardActivityInterceptor }] : []),
      ],
      exports: [AppsUtilService, AppImportExportService],
    });
  }
}
