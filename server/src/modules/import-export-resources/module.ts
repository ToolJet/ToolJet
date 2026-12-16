import { QueryLibraryModule } from '@modules/query-library/module';
import { DynamicModule } from '@nestjs/common';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { EncryptionModule } from '@modules/encryption/module';
import { UsersModule } from '@modules/users/module';
import { DataSourcesModule } from '@modules/data-sources/module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { OrganizationConstantModule } from '@modules/organization-constants/module';
import { InternalTableRepository } from '@modules/tooljet-db/repository';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { AppsRepository } from '@modules/apps/repository';
import { VersionRepository } from '@modules/versions/repository';
import { OrganizationRepository } from '@modules/organizations/repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { FeatureAbilityFactory } from './ability/app';
import { FeatureAbilityFactory as DataSourceFeatureAbility } from './ability/data-source';
import { SubModule } from '@modules/app/sub-module';
import { AppHistoryModule } from '@modules/app-history/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';

export class ImportExportResourcesModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { ImportExportResourcesService, ImportExportResourcesController, ImportExportResourcesControllerV2 } =
      await this.getProviders(configs, 'import-export-resources', ['service', 'controller', 'resources.controller.v2']);

    const { AppImportExportService, ComponentsService, EventsService } = await this.getProviders(configs, 'apps', [
      'services/app-import-export.service',
      'services/component.service',
      'services/event.service',
    ]);

    return this.cacheModule(cacheKey, {
      module: ImportExportResourcesModule,
      imports: [
        await QueryLibraryModule.register(configs),
        await EncryptionModule.register(configs),
        await TooljetDbModule.register(configs),
        await UsersModule.register(configs),
        await DataSourcesModule.register(configs),
        await AppEnvironmentsModule.register(configs),
        await OrganizationConstantModule.register(configs),
        await AppHistoryModule.register(configs),
        await GitSyncConfigsModule.register(configs),
      ],
      controllers: isMainImport ? [ImportExportResourcesController, ImportExportResourcesControllerV2] : [],
      providers: [
        AppsRepository,
        VersionRepository,
        OrganizationRepository,
        GroupPermissionsRepository,
        ImportExportResourcesService,
        AppImportExportService,
        InternalTableRepository,
        DataSourcesRepository,
        FeatureAbilityFactory,
        DataSourceFeatureAbility,
        ComponentsService,
        EventsService,
      ],
      exports: [ImportExportResourcesService, AppImportExportService],
    });
  }
}
