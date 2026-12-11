import { DynamicModule } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { ImportExportResourcesModule } from '@modules/import-export-resources/module';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { InternalTableRepository } from '@modules/tooljet-db/repository';
import { FeatureAbilityFactory } from './ability';

export class CustomTemplatesModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { CustomTemplatesService, CustomTemplatesController } = await this.getProviders(configs, 'custom-templates', [
      'service',
      'controller',
    ]);

    return this.cacheModule(cacheKey, {
      module: CustomTemplatesModule,
      imports: [await ImportExportResourcesModule.register(configs), await TooljetDbModule.register(configs)],
      providers: [CustomTemplatesService, InternalTableRepository, FeatureAbilityFactory],
      controllers: isMainImport ? [CustomTemplatesController] : [],
    });
  }
}
