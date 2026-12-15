import { DynamicModule, Provider, Type } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { CodeModeSourceModule } from '@modules/code-mode-source/module';
import { ImportExportResourcesModule } from '@modules/import-export-resources/module';
import { ImportExportResourcesService } from '@modules/import-export-resources/service';
import { TemplatesModule } from '@modules/templates/module';
import { TemplatesService } from '@modules/templates/service';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { InternalTableRepository } from '@modules/tooljet-db/repository';
import { FeatureAbilityFactory } from './ability';
import { CustomTemplatesController } from './controller';
import { CustomTemplatesService } from './service';

// In CE the edition class is the CE class, and an alias to itself would be circular
const bindEditionClass = (ceClass: Type<unknown>, editionClass: Type<unknown>): Provider[] =>
  ceClass === editionClass ? [] : [{ provide: ceClass, useExisting: editionClass }];

/**
 * All logic is CE, so there are no EE overrides to load. The edition-specific services this module depends on are
 * resolved for the running edition and bound to the CE classes the service injects.
 */
export class CustomTemplatesModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { ImportExportResourcesService: EditionImportExportResourcesService } = await this.getProviders(
      configs,
      'import-export-resources',
      ['service']
    );
    const { TemplatesService: EditionTemplatesService } = await this.getProviders(configs, 'templates', ['service']);

    return this.cacheModule(cacheKey, {
      module: CustomTemplatesModule,
      imports: [
        await CodeModeSourceModule.register(configs),
        await ImportExportResourcesModule.register(configs),
        await TemplatesModule.register(configs),
        await TooljetDbModule.register(configs),
      ],
      providers: [
        ...bindEditionClass(ImportExportResourcesService, EditionImportExportResourcesService),
        ...bindEditionClass(TemplatesService, EditionTemplatesService),
        CustomTemplatesService,
        InternalTableRepository,
        FeatureAbilityFactory,
      ],
      controllers: isMainImport ? [CustomTemplatesController] : [],
    });
  }
}
