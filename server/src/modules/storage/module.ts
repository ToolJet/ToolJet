import { DynamicModule } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { FeatureAbilityFactory } from './ability';
import { StorageService as StorageServiceBase } from './service';

export class StorageModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;
    // CE's public.controller is empty: public and signed links exist only where the EE controller does.
    const { StorageController, StoragePublicController, StorageService } = await this.getProviders(configs, 'storage', [
      'controller',
      'public.controller',
      'service',
    ]);
    const controllers = [StorageController, ...(StoragePublicController ? [StoragePublicController] : [])];
    return this.cacheModule(cacheKey, {
      module: StorageModule,
      imports: [await AppEnvironmentsModule.register(configs)],
      providers: [{ provide: StorageServiceBase, useClass: StorageService }, FeatureAbilityFactory],
      controllers: isMainImport ? controllers : [],
      exports: [StorageServiceBase],
    });
  }
}
