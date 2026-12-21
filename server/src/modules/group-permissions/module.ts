import { DynamicModule } from '@nestjs/common';
import { UserRepository } from '@modules/users/repositories/repository';
import { RolesRepository } from '@modules/roles/repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { RolesModule } from '@modules/roles/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { FeatureAbilityFactory } from './ability';
import { SubModule } from '@modules/app/sub-module';
import { OrganizationRepository } from '@modules/organizations/repository';
import { GroupsV2Service } from './services/groups-v2.service';

export class GroupPermissionsModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      GroupPermissionsService,
      GroupPermissionsUtilService,
      GroupPermissionsControllerV2,
      GranularPermissionsService,
      GranularPermissionsUtilService,
      GroupPermissionLicenseUtilService,
      GroupPermissionsDuplicateService,
      GranularPermissionsController,
      GroupAdminService,
      GroupAdminController,
      WorkspaceGroupsControllerV2,
    } = await this.getProviders(configs, 'group-permissions', [
      'service',
      'util.service',
      'controller',
      'services/granular-permissions.service',
      'util-services/granular-permissions.util.service',
      'util-services/license.util.service',
      'services/duplicate.service',
      'controllers/granular-permissions.controller',
      'services/group-admin.service',
      'controllers/group-admin.controller',
      'workspace-groups.controller.v2',
    ]);

    return this.cacheModule(cacheKey, {
      module: GroupPermissionsModule,
      imports: [await RolesModule.register(configs), await GitSyncConfigsModule.register(configs)],
      controllers: isMainImport
        ? [
            GranularPermissionsController,
            GroupPermissionsControllerV2,
            GroupAdminController,
            WorkspaceGroupsControllerV2,
          ]
        : [],
      providers: [
        GranularPermissionsService,
        GroupPermissionsService,
        GroupPermissionsDuplicateService,
        GroupPermissionsUtilService,
        GranularPermissionsUtilService,
        GroupPermissionLicenseUtilService,
        GroupAdminService,
        OrganizationUsersRepository,
        RolesRepository,
        UserRepository,
        GroupPermissionsRepository,
        FeatureAbilityFactory,
        OrganizationRepository,
        // The edition's own group services (EE subclasses on EE), which the CE class names can't reach.
        {
          provide: GroupsV2Service,
          useFactory: (...dependencies: ConstructorParameters<typeof GroupsV2Service>) =>
            new GroupsV2Service(...dependencies),
          inject: [
            GroupPermissionsService,
            GranularPermissionsService,
            GroupPermissionsRepository,
            GroupPermissionLicenseUtilService,
            UserRepository,
            OrganizationUsersRepository,
          ],
        },
      ],
      exports: [GroupPermissionsUtilService, GranularPermissionsUtilService, GroupAdminService],
    });
  }
}
