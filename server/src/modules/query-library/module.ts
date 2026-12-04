import { ConfigModule, ConfigService } from '@nestjs/config';
import { queryLibraryThrottlerConfig } from './throttler.config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppScopedThrottlerGuard } from '@modules/data-queries/throttler/app-scoped-throttler.guard';
import { DataQueriesUtilService as BaseRuntime } from '@modules/data-queries/util.service';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { AppPermissionsModule } from '@modules/app-permissions/module';
import { VersionRepository } from '@modules/versions/repository';
import { DynamicModule } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { DataSourcesModule } from '@modules/data-sources/module';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { QueryLibraryService as BaseService } from './service';
import { QueryLibraryRepository } from './repository';
import { QueryLibraryAccessGuard } from './guards/query-library-access.guard';
import { ValidateLibraryQueryGuard } from './guards/validate-library-query.guard';
import { ValidateLibraryDataSourceGuard } from './guards/validate-library-data-source.guard';
import { FeatureAbilityFactory } from './ability';
import { FeatureAbilityGuard } from './ability/guard';
import { LibraryDraftService } from './draft.service';
import { LibraryLifecycleService } from './lifecycle.service';
import { DataQueryRepository } from '@modules/data-queries/repository';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { getTooljetEdition } from '@helpers/utils.helper';
export class QueryLibraryModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      QueryLibraryController,
      QueryLibraryService,
      LibraryLifecycleService: SelectedLifecycle,
      LibraryDraftService: SelectedDraft,
    } = await this.getProviders(configs, 'query-library', [
      'controller',
      'service',
      'lifecycle.service',
      'draft.service',
    ]);
    const { AuditLogsModule } = await this.getProviders(configs, 'audit-logs', ['module']);
    const { DataQueriesUtilService } = await this.getProviders(configs, 'data-queries', ['util.service']);
    // EE-only delegates the EE data-queries and app import/export services hand their library work to. CE has none.
    const delegates = [];
    const edition = getTooljetEdition();
    if (edition === TOOLJET_EDITIONS.EE || edition === TOOLJET_EDITIONS.Cloud) {
      const { LibraryConsumerService, LibraryImportExportService } = await this.getProviders(configs, 'query-library', [
        'consumer.service',
        'import-export.service',
      ]);
      delegates.push(LibraryConsumerService, LibraryImportExportService);
    }

    return this.cacheModule(cacheKey, {
      module: QueryLibraryModule,
      imports: [
        await AuditLogsModule.register(configs),
        await DataSourcesModule.register(configs),
        await AppEnvironmentsModule.register(configs),
        await AppPermissionsModule.register(configs),
        // Library promote checks a ToolJet DB query's tables are in the target environment.
        await TooljetDbModule.register(configs),
        ThrottlerModule.forRootAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: queryLibraryThrottlerConfig,
        }),
      ],
      providers: [
        { provide: BaseService, useClass: QueryLibraryService },
        { provide: BaseRuntime, useClass: DataQueriesUtilService },
        VersionRepository,
        AppScopedThrottlerGuard,
        { provide: LibraryLifecycleService, useClass: SelectedLifecycle },
        { provide: LibraryDraftService, useClass: SelectedDraft },
        FeatureAbilityFactory,
        FeatureAbilityGuard,
        QueryLibraryRepository,
        DataSourcesRepository,
        QueryLibraryAccessGuard,
        ValidateLibraryQueryGuard,
        ValidateLibraryDataSourceGuard,
        ...(delegates.length ? [DataQueryRepository, ...delegates] : []),
      ],
      controllers: isMainImport ? [QueryLibraryController] : [],
      exports: [BaseService, QueryLibraryRepository, LibraryLifecycleService, LibraryDraftService, ...delegates],
    });
  }
}
