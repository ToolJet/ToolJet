import { Module, DynamicModule } from '@nestjs/common';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { EncryptionModule } from '@modules/encryption/module';
import { OrganizationConstantRepository } from './repository';
import { FeatureAbilityFactory } from './ability';
import { OrganizationRepository } from '@modules/organizations/repository';
import { AppsRepository } from '@modules/apps/repository';
import { SubModule } from '@modules/app/sub-module';
import { ConstantPinsController } from './pins.controller';
import { ConstantPinsService } from './pins.service';
import { ConstantDependentsController } from './dependents.controller';
import { ConstantDependentsService } from './dependents.service';

@Module({})
export class OrganizationConstantModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      OrganizationConstantController,
      OrganizationConstantControllerV2,
      OrganizationConstantsService,
      OrganizationConstantsUtilService,
      EnvironmentConstantsService,
    } = await this.getProviders(configs, 'organization-constants', [
      'controller',
      'controller.v2',
      'service',
      'util.service',
      'services/environment-constants.service',
    ]);

    return this.cacheModule(cacheKey, {
      module: OrganizationConstantModule,
      imports: [await AppEnvironmentsModule.register(configs), await EncryptionModule.register(configs)],
      controllers: isMainImport
        ? [
            OrganizationConstantController,
            OrganizationConstantControllerV2,
            ConstantPinsController,
            ConstantDependentsController,
          ]
        : [],
      providers: [
        EnvironmentConstantsService,
        OrganizationConstantsUtilService,
        OrganizationConstantRepository,
        OrganizationRepository,
        AppsRepository,
        OrganizationConstantsService,
        ConstantPinsService,
        ConstantDependentsService,
        FeatureAbilityFactory,
      ],
      exports: [EnvironmentConstantsService, OrganizationConstantsUtilService],
    });
  }
}
