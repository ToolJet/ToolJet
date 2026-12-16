import { DynamicModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EncryptionModule } from '@modules/encryption/module';
import { ImportExportResourcesModule } from '@modules/import-export-resources/module';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { AppsModule } from '@modules/apps/module';
import { VersionModule } from '@modules/versions/module';
import { PluginsModule } from '@modules/plugins/module';
import { OrganizationGitSyncRepository } from './repository';
import { VersionRepository } from '@modules/versions/repository';
import { SubModule } from '@modules/app/sub-module';
import { FeatureAbilityFactory } from './ability';
import { getImportPath, TOOLJET_EDITIONS } from '@modules/app/constants';
import { getTooljetEdition } from '@helpers/utils.helper';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';

export class GitSyncModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      GitSyncController,
      GitSyncService,
      SourceControlProviderService,
      HTTPSGitSyncService,
      GitLabGitSyncService,
      BitbucketGitSyncService,
      HTTPSGitSyncUtilityService,
      GitLabGitSyncUtilityService,
      BitbucketGitSyncUtilityService,
      BaseGitUtilService,
      BaseGitSyncService,
      GitSyncAdapter,
      WorkspaceGitSyncAdapter,
      GitMirrorWarmerService,
    } = await this.getProviders(configs, 'git-sync', [
      'controller',
      'service',
      'source-control-provider',
      'providers/github-https/service',
      'providers/gitlab/service',
      'providers/bitbucket/service',
      'providers/github-https/util.service',
      'providers/gitlab/util.service',
      'providers/bitbucket/util.service',
      'base-git-util.service',
      'base-git.service',
      'git-sync-adapter',
      'workspace-git-sync-adapter',
      'git-mirror-warmer.service',
    ]);

    const edition = getTooljetEdition();
    const isEEOrCloud = edition === TOOLJET_EDITIONS.EE || edition === TOOLJET_EDITIONS.Cloud;

    const additionalProviders: any[] = [];
    if (isEEOrCloud) {
      const importPath = await getImportPath(configs?.IS_GET_CONTEXT);
      const { AutoSyncAdminService } = await import(`${importPath}/git-sync-webhooks/services/auto-sync-admin.service`);
      additionalProviders.push(AutoSyncAdminService);
    }

    return this.cacheModule(cacheKey, {
      module: GitSyncModule,
      imports: [
        ConfigModule,
        await GitSyncConfigsModule.register(configs),
        await EncryptionModule.register(configs),
        await ImportExportResourcesModule.register(configs),
        await TooljetDbModule.register(configs),
        await AppsModule.register(configs),
        await VersionModule.register(configs),
        await PluginsModule.register(configs),
        await AppEnvironmentsModule.register(configs),
      ],
      controllers: isMainImport ? [GitSyncController] : [],
      providers: [
        OrganizationGitSyncRepository,
        VersionRepository,
        BaseGitUtilService,
        BaseGitSyncService,
        GitSyncService,
        HTTPSGitSyncService,
        GitLabGitSyncService,
        BitbucketGitSyncService,
        HTTPSGitSyncUtilityService,
        GitLabGitSyncUtilityService,
        BitbucketGitSyncUtilityService,
        // Registry of git-sync provider adapters — the SINGLE place a new provider (e.g. Bitbucket)
        // is added. The dispatcher (SourceControlProviderService) resolves by gitType from this list,
        // so no dispatcher/base/adapter file changes are needed to add a provider.
        {
          provide: 'GIT_SYNC_PROVIDER_ADAPTERS',
          useFactory: (https, gitlab, bitbucket) => [https, gitlab, bitbucket],
          inject: [HTTPSGitSyncService, GitLabGitSyncService, BitbucketGitSyncService],
        },
        SourceControlProviderService,
        FeatureAbilityFactory,
        GitSyncAdapter,
        WorkspaceGitSyncAdapter,
        GitMirrorWarmerService,
        ...additionalProviders,
      ],
      exports: [
        HTTPSGitSyncUtilityService,
        GitLabGitSyncUtilityService,
        BitbucketGitSyncUtilityService,
        BaseGitSyncService,
        BaseGitUtilService,
        GitSyncAdapter,
        WorkspaceGitSyncAdapter,
        OrganizationGitSyncRepository,
        SourceControlProviderService,
        GitMirrorWarmerService,
      ],
    });
  }
}
