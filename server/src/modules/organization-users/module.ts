import { DynamicModule } from '@nestjs/common';
import { EncryptionModule } from '@modules/encryption/module';
import { UserRepository } from '@modules/users/repositories/repository';
import { UserBanListRepository } from '@modules/users/repositories/user-ban-list.repository';
import { RolesRepository } from '@modules/roles/repository';
import { OrganizationUsersRepository } from './repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { SessionModule } from '@modules/session/module';
import { InstanceSettingsModule } from '@modules/instance-settings/module';
import { GroupPermissionsModule } from '@modules/group-permissions/module';
import { RolesModule } from '@modules/roles/module';
import { SetupOrganizationsModule } from '@modules/setup-organization/module';
import { FeatureAbilityFactory } from './ability';
import { OrganizationRepository } from '@modules/organizations/repository';
import { SubModule } from '@modules/app/sub-module';
import { UsersModule } from '@modules/users/module';

export class OrganizationUsersModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      OrganizationUsersController,
      OrganizationUsersUsersControllerV2,
      OrganizationUsersWorkspaceUsersControllerV2,
      OrganizationUsersService,
      OrganizationUsersUtilService,
      UserDetailsService,
    } = await this.getProviders(configs, 'organization-users', [
      'controller',
      'users.controller.v2',
      'workspace-users.controller.v2',
      'service',
      'util.service',
      'services/user-details.service',
    ]);
    return this.cacheModule(cacheKey, {
      module: OrganizationUsersModule,
      imports: [
        await EncryptionModule.register(configs),
        await SessionModule.register(configs),
        await InstanceSettingsModule.register(configs),
        await RolesModule.register(configs),
        await GroupPermissionsModule.register(configs),
        await SetupOrganizationsModule.register(configs),
        await UsersModule.register(configs),
      ],
      controllers: isMainImport
        ? [OrganizationUsersController, OrganizationUsersUsersControllerV2, OrganizationUsersWorkspaceUsersControllerV2]
        : [],
      providers: [
        OrganizationUsersService,
        OrganizationUsersUtilService,
        OrganizationUsersRepository,
        OrganizationRepository,
        RolesRepository,
        UserRepository,
        UserBanListRepository,
        UserDetailsService,
        GroupPermissionsRepository,
        FeatureAbilityFactory,
      ],
      exports: [OrganizationUsersUtilService, UserDetailsService],
    });
  }
}
