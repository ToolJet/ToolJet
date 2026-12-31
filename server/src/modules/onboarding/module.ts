import { RateLimitModule } from '@modules/rate-limit/module';
import { DynamicModule } from '@nestjs/common';
import { MetaModule } from '@modules/meta/module';
import { InstanceSettingsModule } from '@modules/instance-settings/module';
import { SessionModule } from '@modules/session/module';
import { OrganizationUsersModule } from '@modules/organization-users/module';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { UserRepository } from '@modules/users/repositories/repository';
import { UserBanListRepository } from '@modules/users/repositories/user-ban-list.repository';
import { OrganizationRepository } from '@modules/organizations/repository';
import { RolesModule } from '@modules/roles/module';
import { FeatureAbilityFactory } from './ability';
import { SetupOrganizationsModule } from '@modules/setup-organization/module';
import { SubModule } from '@modules/app/sub-module';

export class OnboardingModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { OnboardingService, OnboardingUtilService, OnboardingController } = await this.getProviders(
      configs,
      'onboarding',
      ['service', 'util.service', 'controller']
    );

    return this.cacheModule(cacheKey, {
      module: OnboardingModule,
      imports: [
        RateLimitModule,
        await MetaModule.register(configs),
        await RolesModule.register(configs),
        await InstanceSettingsModule.register(configs),
        await SessionModule.register(configs),
        await OrganizationUsersModule.register(configs),
        await SetupOrganizationsModule.register(configs),
      ],
      providers: [
        OnboardingService,
        OnboardingUtilService,
        OrganizationUsersRepository,
        UserRepository,
        UserBanListRepository,
        OrganizationRepository,
        FeatureAbilityFactory,
      ],
      controllers: isMainImport ? [OnboardingController] : [],
      exports: [OnboardingUtilService],
    });
  }
}
