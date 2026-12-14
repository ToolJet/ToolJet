import { DynamicModule } from '@nestjs/common';
import { FeatureAbilityFactory } from './ability';
import { SubModule } from '@modules/app/sub-module';
import { OrganizationRepository } from '@modules/organizations/repository';

export class AppEnvironmentsModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { AppEnvironmentsController, EnvironmentsControllerV2, AppEnvironmentService, AppEnvironmentUtilService } =
      await this.getProviders(configs, 'app-environments', [
        'controller',
        'environments.controller.v2',
        'service',
        'util.service',
      ]);

    return this.cacheModule(cacheKey, {
      module: AppEnvironmentsModule,
      controllers: isMainImport ? [AppEnvironmentsController, EnvironmentsControllerV2] : [],
      providers: [AppEnvironmentService, AppEnvironmentUtilService, FeatureAbilityFactory, OrganizationRepository],
      exports: [AppEnvironmentUtilService],
    });
  }
}
