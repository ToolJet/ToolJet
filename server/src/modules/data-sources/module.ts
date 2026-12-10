import { DynamicModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { EncryptionModule } from '@modules/encryption/module';
import { DataSourcesRepository } from './repository';
import { PluginsRepository } from '@modules/plugins/repository';
import { OrganizationConstantModule } from '@modules/organization-constants/module';
import { FeatureAbilityFactory } from './ability';
import { InstanceSettingsModule } from '@modules/instance-settings/module';
import { VersionRepository } from '@modules/versions/repository';
import { AppsRepository } from '@modules/apps/repository';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { OrganizationRepository } from '@modules/organizations/repository';
import { SessionModule } from '@modules/session/module';
import { SubModule } from '@modules/app/sub-module';
import { InMemoryCacheModule } from '@modules/inMemoryCache/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { AppPermissionsModule } from '@modules/app-permissions/module';
import { FolderDataSourcesModule } from '@modules/folder-data-sources/module';
import { CustomDomainsModule } from '@modules/custom-domains/module';
import { DataSourceActivityService } from './dashboard/activity.service';
import { DataSourceActivityInterceptor } from './dashboard/activity.interceptor';
import { DataSourcesDashboardController } from './dashboard/dashboard.controller';
import { DataSourcesDashboardService } from './dashboard/dashboard.service';
import { DataSourcesPinsController } from './dashboard/pins.controller';
import { DataSourcesPinsService } from './dashboard/pins.service';
import { DataSourcesBulkService } from './dashboard/bulk.service';
import { DataSourcesBulkFolderDeleteService } from './dashboard/bulk-folder-delete.service';
import { FoldersModule } from '@modules/folders/module';
import { DataSource } from 'typeorm';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { DataSourceSuggestion } from '@entities/data_source_suggestion.entity';
import { SuggestionsController } from './suggestions/suggestions.controller';
import { SuggestionsReceiverController } from './suggestions/suggestions-receiver.controller';
import { Metadata } from '@entities/metadata.entity';
import { SuggestionsService } from './suggestions/suggestions.service';
import { SuggestionThrottlerGuard } from './suggestions/suggestion-throttler.guard';

function parsePositiveInt(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export class DataSourcesModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      DataSourcesService,
      DataSourcesController,
      DataSourcesUtilService,
      PluginsServiceSelector,
      SampleDataSourceService,
      GitSyncDataSourceCreateGuard,
      GitSyncDataSourceEditGuard,
    } = await this.getProviders(configs, 'data-sources', [
      'service',
      'controller',
      'util.service',
      'services/plugin-selector.service',
      'services/sample-ds.service',
      'guards/git-sync-datasource.guard',
    ]);

    const { AppEnvironmentUtilService } = await this.getProviders(configs, 'app-environments', ['util.service']);
    const { DataQueriesUtilService } = await this.getProviders(configs, 'data-queries', ['util.service']);
    const { GitSyncConfigsUtilService } = await this.getProviders(configs, 'git-sync-configs', ['util.service']);
    const { FolderDataSourcesUtilService } = await this.getProviders(configs, 'folder-data-sources', ['util.service']);
    const { FoldersService } = await this.getProviders(configs, 'folders', ['service']);

    return this.cacheModule(cacheKey, {
      module: DataSourcesModule,
      imports: [
        await AppEnvironmentsModule.register(configs),
        await EncryptionModule.register(configs),
        await OrganizationConstantModule.register(configs),
        await InstanceSettingsModule.register(configs),
        await TooljetDbModule.register(configs),
        await SessionModule.register(configs),
        await InMemoryCacheModule.register(configs),
        await GitSyncConfigsModule.register(configs),
        await AppPermissionsModule.register(configs!),
        await FolderDataSourcesModule.register(configs),
        await FoldersModule.register(configs),
        await CustomDomainsModule.register(configs!),
        TypeOrmModule.forFeature([DataSourceSuggestion, Metadata]),
        // 20/hour per user. Own bucket — not shared with data-queries or frontend-metrics throttling.
        ThrottlerModule.forRootAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => [
            {
              ttl: parsePositiveInt(config.get('DATA_SOURCE_SUGGESTION_THROTTLE_TTL'), 3_600_000),
              limit: parsePositiveInt(config.get('DATA_SOURCE_SUGGESTION_THROTTLE_LIMIT'), 20),
            },
          ],
        }),
      ],
      providers: [
        DataSourcesService,
        SuggestionsService,
        SuggestionThrottlerGuard,
        DataSourcesRepository,
        VersionRepository,
        AppsRepository,
        DataSourcesUtilService,
        DataQueriesUtilService,
        PluginsServiceSelector,
        PluginsRepository,
        SampleDataSourceService,
        FeatureAbilityFactory,
        OrganizationRepository,
        GitSyncDataSourceCreateGuard,
        GitSyncDataSourceEditGuard,
        DataSourceActivityService,
        {
          provide: DataSourcesDashboardService,
          useFactory: (
            dataSource,
            abilityService,
            gitSyncConfigsUtilService,
            dataSourcesUtilService,
            appEnvironmentUtilService,
            licenseTermsService,
            eventEmitter
          ) =>
            new DataSourcesDashboardService(
              dataSource,
              abilityService,
              gitSyncConfigsUtilService,
              dataSourcesUtilService,
              appEnvironmentUtilService,
              licenseTermsService,
              eventEmitter
            ),
          inject: [
            DataSource,
            AbilityService,
            GitSyncConfigsUtilService,
            DataSourcesUtilService,
            AppEnvironmentUtilService,
            LicenseTermsService,
            EventEmitter2,
          ],
        },
        DataSourcesPinsService,
        {
          provide: DataSourcesBulkService,
          useFactory: (
            dataSource,
            dashboardService,
            dataSourcesService,
            folderDataSourcesUtilService,
            gitSyncConfigsUtilService,
            eventEmitter
          ) =>
            new DataSourcesBulkService(
              dataSource,
              dashboardService,
              dataSourcesService,
              folderDataSourcesUtilService,
              gitSyncConfigsUtilService,
              eventEmitter
            ),
          inject: [
            DataSource,
            DataSourcesDashboardService,
            DataSourcesService,
            FolderDataSourcesUtilService,
            GitSyncConfigsUtilService,
            EventEmitter2,
          ],
        },
        {
          provide: DataSourcesBulkFolderDeleteService,
          useFactory: (dataSource, dashboardService, foldersService, bulkService) =>
            new DataSourcesBulkFolderDeleteService(dataSource, dashboardService, foldersService, bulkService),
          inject: [DataSource, DataSourcesDashboardService, FoldersService, DataSourcesBulkService],
        },
        ...(isMainImport ? [{ provide: APP_INTERCEPTOR, useClass: DataSourceActivityInterceptor }] : []),
      ],
      controllers: isMainImport
        ? [
            DataSourcesController,
            DataSourcesDashboardController,
            DataSourcesPinsController,
            SuggestionsController,
            SuggestionsReceiverController,
          ]
        : [],
      exports: [DataSourcesUtilService, SampleDataSourceService, PluginsServiceSelector],
    });
  }
}
