import { DynamicModule } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { FeatureAbilityFactory } from './ability';
import { RolesRepository } from '@modules/roles/repository';
import { StorageService as StorageServiceBase } from './service';
import { TooljetStorageDataOperationsService as TooljetStorageDataOperationsServiceBase } from './data-operations.service';

export class StorageModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;
    // CE's public.controller is empty: public and signed links exist only where the EE controller does.
    const { StorageController, StoragePublicController, StorageService, TooljetStorageDataOperationsService } =
      await this.getProviders(configs, 'storage', [
        'controller',
        'public.controller',
        'service',
        'data-operations.service',
      ]);
    const controllers = [StorageController, ...(StoragePublicController ? [StoragePublicController] : [])];
    return this.cacheModule(cacheKey, {
      module: StorageModule,
      imports: [await AppEnvironmentsModule.register(configs)],
      providers: [
        { provide: StorageServiceBase, useClass: StorageService },
        // The ToolJet Storage data source; PluginsServiceSelector routes the tooljetstorage kind to it.
        { provide: TooljetStorageDataOperationsServiceBase, useClass: TooljetStorageDataOperationsService },
        RolesRepository,
        FeatureAbilityFactory,
      ],
      controllers: isMainImport ? controllers : [],
      exports: [StorageServiceBase, TooljetStorageDataOperationsServiceBase],
    });
  }
}
