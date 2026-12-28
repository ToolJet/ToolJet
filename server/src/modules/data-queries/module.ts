import { BullModule } from '@nestjs/bullmq';
import { DynamicModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { VersionRepository } from '@modules/versions/repository';
import { DataQueryRepository } from './repository';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { DataSourcesModule } from '@modules/data-sources/module';
import { FeatureAbilityFactory as AppFeatureAbilityFactory } from './ability/app';
import { FeatureAbilityFactory as DataSourceFeatureAbilityFactory } from './ability/data-source';
import { AppsRepository } from '@modules/apps/repository';
import { OrganizationRepository } from '@modules/organizations/repository';
import { SubModule } from '@modules/app/sub-module';
import { AppPermissionsModule } from '@modules/app-permissions/module';
import { AppHistoryModule } from '@modules/app-history/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { DataQueryFolderMappingRepository } from '@modules/data-query-folders/repository';
import { AppScopedThrottlerGuard } from './throttler/app-scoped-throttler.guard';
import { QueryLibraryModule } from '@modules/query-library/module';
import { getImportPath, TOOLJET_EDITIONS } from '@modules/app/constants';
import { getTooljetEdition } from '@helpers/utils.helper';
import { parsePositiveInt, readQueryStreamLimits } from './streams/limits';
import { QueryStreamService } from './streams/query-stream.service';

export class DataQueriesModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      DataQueriesController,
      DataQueriesService,
      DataQueriesUtilService,
      GitSyncQueryEditGuard,
      QueryStreamController,
    } = await this.getProviders(configs, 'data-queries', [
      'controller',
      'service',
      'util.service',
      'guards/git-sync-query-edit.guard',
      'streams/controller',
    ]);

    // Query response caching is EE/Cloud only. Skipped in migration/get-context mode so a
    // migration never opens the cache's Redis connection.
    const cacheProviders = [];
    const cacheExports = [];
    const cacheImports = [];
    const edition = getTooljetEdition();
    if ((edition === TOOLJET_EDITIONS.EE || edition === TOOLJET_EDITIONS.Cloud) && !configs?.IS_GET_CONTEXT) {
      const importPath = await getImportPath(configs?.IS_GET_CONTEXT);
      const { queryResultCacheProviders, queryResultCacheExports } = await import(
        `${importPath}/data-queries/cache/query-result-cache.providers`
      );
      cacheProviders.push(...queryResultCacheProviders);
      cacheExports.push(...queryResultCacheExports);
      if (isMainImport && process.env.WORKER === 'true') {
        const { QueryCacheCleanupService } = await import(
          `${importPath}/data-queries/cache/query-cache-cleanup.service`
        );
        const { QueryCacheCleanupProcessor, QUERY_CACHE_CLEANUP_QUEUE } = await import(
          `${importPath}/data-queries/cache/query-cache-cleanup.processor`
        );
        cacheImports.push(
          BullModule.registerQueue({
            name: QUERY_CACHE_CLEANUP_QUEUE,
            defaultJobOptions: {
              attempts: 3,
              backoff: { type: 'exponential', delay: 2000 },
              removeOnComplete: 10,
              removeOnFail: 50,
            },
          })
        );
        cacheProviders.push(QueryCacheCleanupService, QueryCacheCleanupProcessor);
      }
    }

    return this.cacheModule(cacheKey, {
      module: DataQueriesModule,
      imports: [
        await QueryLibraryModule.register(configs),
        ...cacheImports,
        await AppEnvironmentsModule.register(configs),
        await DataSourcesModule.register(configs),
        await AppPermissionsModule.register(configs),
        await AppHistoryModule.register(configs),
        await GitSyncConfigsModule.register(configs),
        // 50/s per (user, app). Single-pod counters until Redis storage added.
        ThrottlerModule.forRootAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => [
            {
              ttl: parsePositiveInt(config.get('DATA_QUERY_RUN_TTL'), 1000),
              limit: parsePositiveInt(config.get('DATA_QUERY_RUN_LIMIT'), 50),
            },
          ],
        }),
      ],
      providers: [
        DataQueryRepository,
        VersionRepository,
        AppsRepository,
        DataSourcesRepository,
        OrganizationRepository,
        DataQueriesService,
        DataQueriesUtilService,
        AppFeatureAbilityFactory,
        DataSourceFeatureAbilityFactory,
        DataQueryFolderMappingRepository,
        AppScopedThrottlerGuard,
        GitSyncQueryEditGuard,
        {
          // Factory, not class injection: DataQueriesService / DataQueriesUtilService here are the
          // edition-resolved classes from getProviders (EE subclasses on EE), so DI resolves on every edition.
          provide: QueryStreamService,
          inject: [ConfigService, DataQueriesUtilService, DataQueriesService, DataQueryRepository],
          useFactory: (config: ConfigService, util, service, repository: DataQueryRepository) =>
            new QueryStreamService(
              readQueryStreamLimits((key) => config.get(key)),
              util,
              service,
              repository
            ),
        },
        ...cacheProviders,
      ],
      exports: [DataQueriesUtilService, DataQueriesService, ...cacheExports],
      controllers: isMainImport ? [DataQueriesController, QueryStreamController] : [],
    });
  }
}
