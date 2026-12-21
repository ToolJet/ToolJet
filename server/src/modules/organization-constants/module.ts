import { Module, DynamicModule } from '@nestjs/common';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { EncryptionModule } from '@modules/encryption/module';
import { OrganizationConstantRepository } from './repository';
import { FeatureAbilityFactory } from './ability';
import { OrganizationRepository } from '@modules/organizations/repository';
import { AppsRepository } from '@modules/apps/repository';
import { SubModule } from '@modules/app/sub-module';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { ConstantsV2Service } from './services/constants-v2.service';

@Module({})
export class OrganizationConstantModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      OrganizationConstantController,
      OrganizationConstantsService,
      OrganizationConstantsUtilService,
      EnvironmentConstantsService,
      WorkspaceConstantsControllerV2,
    } = await this.getProviders(configs, 'organization-constants', [
      'controller',
      'constants.controller.v2',
      'service',
      'util.service',
      'services/environment-constants.service',
    ]);

    return this.cacheModule(cacheKey, {
      module: OrganizationConstantModule,
      imports: [await AppEnvironmentsModule.register(configs), await EncryptionModule.register(configs)],
      controllers: isMainImport ? [OrganizationConstantController, WorkspaceConstantsControllerV2] : [],
      providers: [
        EnvironmentConstantsService,
        OrganizationConstantsUtilService,
        OrganizationConstantRepository,
        OrganizationRepository,
        AppsRepository,
        OrganizationConstantsService,
        FeatureAbilityFactory,
        GroupPermissionsRepository,
        // The edition's own constants services (EE subclasses on EE), which the CE class names can't reach.
        {
          provide: ConstantsV2Service,
          useFactory: (...dependencies: ConstructorParameters<typeof ConstantsV2Service>) =>
            new ConstantsV2Service(...dependencies),
          inject: [
            OrganizationConstantsService,
            OrganizationConstantsUtilService,
            EnvironmentConstantsService,
            OrganizationConstantRepository,
            LicenseTermsService,
          ],
        },
      ],
      exports: [EnvironmentConstantsService, OrganizationConstantsUtilService],
    });
  }
}
