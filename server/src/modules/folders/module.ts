import { FeatureAbilityFactory } from './ability';
import { SubModule } from '@modules/app/sub-module';
import { DynamicModule } from '@nestjs/common';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { FoldersRepository } from './repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { OrganizationRepository } from '@modules/organizations/repository';

export class FoldersModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      FoldersController,
      AppFoldersControllerV2,
      ModuleFoldersControllerV2,
      WorkflowFoldersControllerV2,
      FoldersService,
      FoldersUtilService,
    } = await this.getProviders(configs, 'folders', ['controller', 'folders.controller.v2', 'service', 'util.service']);

    return this.cacheModule(cacheKey, {
      module: FoldersModule,
      imports: [await GitSyncConfigsModule.register(configs)],
      controllers: isMainImport
        ? [FoldersController, AppFoldersControllerV2, ModuleFoldersControllerV2, WorkflowFoldersControllerV2]
        : [],
      providers: [
        FoldersUtilService,
        FoldersService,
        FeatureAbilityFactory,
        FoldersRepository,
        GroupPermissionsRepository,
        OrganizationRepository,
      ],
      exports: [FoldersUtilService],
    });
  }
}
