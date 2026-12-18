import { DynamicModule, Module } from '@nestjs/common';
import { getImportPath } from '@modules/app/constants';
import { SubModule } from '@modules/app/sub-module';
import { ThemesModule } from '@modules/organization-themes/module';
import { FoldersModule } from '@modules/folders/module';
import { FolderAppsModule } from '@modules/folder-apps/module';
import { OrganizationsModule } from '@modules/organizations/module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
import { OrganizationRepository } from '@modules/organizations/repository';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { VersionRepository } from '@modules/versions/repository';
import { DataSourcesModule } from '@modules/data-sources/module';
import { AiModule } from '@modules/ai/module';
import { AppsRepository } from '@modules/apps/repository';
import { AppPermissionsModule } from '@modules/app-permissions/module';
import { FeatureAbilityFactory } from './ability';
import { ImportExportResourcesModule } from '@modules/import-export-resources/module';
import { RolesRepository } from '@modules/roles/repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { OrganizationGitSyncRepository } from '@modules/git-sync/repository';
import { AppHistoryModule } from '@modules/app-history/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { DataSource } from 'typeorm';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { ModulesDependentsService } from './dependents.service';
@Module({})
export class ModulesModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const importPath = await getImportPath(configs.IS_GET_CONTEXT);
    const { ModulesController } = await import(`${importPath}/modules/modules.controller`);
    const { AppsService } = await import(`${importPath}/apps/service`);
    const { AppsUtilService } = await import(`${importPath}/apps/util.service`);
    const { PageService } = await import(`${importPath}/apps/services/page.service`);
    const { EventsService } = await import(`${importPath}/apps/services/event.service`);
    const { ComponentsService } = await import(`${importPath}/apps/services/component.service`);
    const { PageHelperService } = await import(`${importPath}/apps/services/page.util.service`);
    const { ValidAppGuard } = await import(`${importPath}/apps/guards/valid-app.guard`);
    const { GitSyncConfigsUtilService } = await this.getProviders(configs, 'git-sync-configs', ['util.service']);

    return this.cacheModule(cacheKey, {
      module: ModulesModule,
      imports: [
        await FolderAppsModule.register(configs),
        await ThemesModule.register(configs),
        await FoldersModule.register(configs),
        await OrganizationsModule.register(configs),
        await AppEnvironmentsModule.register(configs),
        await DataSourcesModule.register(configs),
        await AiModule.register(configs),
        await AppPermissionsModule.register(configs),
        await ImportExportResourcesModule.register(configs),
        await AppHistoryModule.register(configs),
        await GitSyncConfigsModule.register(configs),
      ],
      controllers: isMainImport ? [ModulesController] : [],
      providers: [
        AppsService,
        VersionRepository,
        AppsRepository,
        PageService,
        EventsService,
        AppsUtilService,
        ComponentsService,
        PageHelperService,
        OrganizationRepository,
        DataSourcesRepository,
        FeatureAbilityFactory,
        RolesRepository,
        GroupPermissionsRepository,
        ValidAppGuard,
        OrganizationGitSyncRepository,
        {
          provide: ModulesDependentsService,
          useFactory: (dataSource, abilityService, gitSyncConfigsUtilService) =>
            new ModulesDependentsService(dataSource, abilityService, gitSyncConfigsUtilService),
          inject: [DataSource, AbilityService, GitSyncConfigsUtilService],
        },
      ],
      exports: [AppsUtilService],
    });
  }
}
