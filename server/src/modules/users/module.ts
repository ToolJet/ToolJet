import { DynamicModule } from '@nestjs/common';
import { UserRepository } from './repositories/repository';
import { UserBanListRepository } from './repositories/user-ban-list.repository';
import { SessionModule } from '@modules/session/module';
import { FeatureAbilityFactory } from './ability';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { SubModule } from '@modules/app/sub-module';
import { UserMfaRepository } from '@modules/auth/mfa/repository';
import { OrganizationRepository } from '@modules/organizations/repository';

export class UsersModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { UsersService, UsersController, UsersControllerV2, UsersUtilService } = await this.getProviders(
      configs,
      'users',
      ['service', 'util.service', 'controller', 'users.controller.v2']
    );

    return this.cacheModule(cacheKey, {
      module: UsersModule,
      imports: [await SessionModule.register(configs)],
      controllers: isMainImport ? [UsersController, UsersControllerV2] : [],
      providers: [
        UsersService,
        UserRepository,
        UserBanListRepository,
        UsersUtilService,
        FeatureAbilityFactory,
        OrganizationUsersRepository,
        UserMfaRepository,
        OrganizationRepository,
      ],
      exports: [UsersService, UsersUtilService, UserBanListRepository],
    });
  }
}
