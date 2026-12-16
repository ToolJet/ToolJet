import { DynamicModule } from '@nestjs/common';
import { AppsRepository } from '@modules/apps/repository';
import { VersionRepository } from '@modules/versions/repository';
import { GitSyncModule } from '@modules/git-sync/module';
import { GitSyncConfigsModule } from '@modules/git-sync-configs/module';
import { AppsModule } from '@modules/apps/module';
import { TooljetDbModule } from '@modules/tooljet-db/module';
import { ImportExportResourcesModule } from '@modules/import-export-resources/module';
import { VersionModule } from '@modules/versions/module';
import { FeatureAbilityFactory } from '@modules/app-git/ability/index';
// Versions' ability factory — the git-aware version save/delete controller reuses the VERSIONS
// permission model (MODULES.VERSION + FEATURE_KEY.APP_VERSION_*), so its FeatureAbilityGuard must be
// able to moduleRef.resolve the versions factory in this module's scope. Aliased to avoid the clash
// with app-git's own FeatureAbilityFactory above.
import { FeatureAbilityFactory as VersionsFeatureAbilityFactory } from '@modules/versions/ability';
import { OrganizationGitSyncRepository } from '@modules/git-sync/repository';
import { SubModule } from '@modules/app/sub-module';
import { FolderAppsModule } from '@modules/folder-apps/module';
import { FoldersModule } from '@modules/folders/module';
import { WebhookSkipFlagModule } from '@modules/git-sync-webhooks/webhook-skip-flag.module';
import { AppEnvironmentsModule } from '@modules/app-environments/module';
export class AppGitModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      AppGitController,
      AppGitService,
      SourceControlProviderService,
      HTTPSAppGitService,
      GitLabAppGitService,
      BitbucketAppGitService,
      HTTPSAppGitUtilityService,
      GitLabAppGitUtilityService,
      BitbucketAppGitUtilityService,
      AppVersionRenameListener,
      AppGitOperationsUtil,
      AppGitFileOperationsUtil,
      GitOperationsUtil,
      BranchingBusinessUtil,
      DataSourceBranchUtil,
    } = await this.getProviders(configs, 'app-git', [
      'controller',
      'service',
      'source-control-provider',
      'providers/github-https/service',
      'providers/gitlab/service',
      'providers/bitbucket/service',
      'providers/github-https/util.service',
      'providers/gitlab/util.service',
      'providers/bitbucket/util.service',
      'listener',
      'shared/app-git-operations.util',
      'shared/app-git-file-operations.util',
      'shared/git-operations.util',
      'shared/branching-business.util',
      'shared/datasource-branch.util',
    ]);

    // Git-aware version save/delete (edition-resolved: EE real, CE stub).
    const { AppGitVersionsController, AppGitVersionService } = await this.getProviders(configs, 'app-git', [
      'controllers/versions.controller',
      'services/versions.service',
    ]);

    const { GitConflictDetectionService } = await this.getProviders(configs, 'platform-git-sync', [
      'git-conflict-detection.service',
    ]);
    return this.cacheModule(cacheKey, {
      module: AppGitModule,
      imports: [
        await FolderAppsModule.register(configs),
        await FoldersModule.register(configs),
        await AppsModule.register(configs),
        await GitSyncModule.register(configs),
        await GitSyncConfigsModule.register(configs),
        await TooljetDbModule.register(configs),
        await ImportExportResourcesModule.register(configs),
        await VersionModule.register(configs),
        await WebhookSkipFlagModule.register(configs),
        await AppEnvironmentsModule.register(configs),
      ],
      controllers: isMainImport ? [AppGitController, AppGitVersionsController] : [],
      providers: [
        OrganizationGitSyncRepository,
        AppsRepository,
        AppGitService,
        AppGitVersionService,
        // Registered so the versions FeatureAbilityGuard (used by AppGitVersionsController) can
        // moduleRef.resolve it — same permission model as the versions endpoints.
        VersionsFeatureAbilityFactory,
        // Registry of app-git provider adapters — the SINGLE place a new provider (e.g. Bitbucket) is
        // added. The dispatcher resolves by gitType from this list, so no dispatcher/base/adapter file
        // changes are needed to add a provider.
        {
          provide: 'APP_GIT_PROVIDER_ADAPTERS',
          useFactory: (https, gitlab, bitbucket) => [https, gitlab, bitbucket],
          inject: [HTTPSAppGitService, GitLabAppGitService, BitbucketAppGitService],
        },
        SourceControlProviderService,
        HTTPSAppGitService,
        GitLabAppGitService,
        BitbucketAppGitService,
        HTTPSAppGitUtilityService,
        GitLabAppGitUtilityService,
        BitbucketAppGitUtilityService,
        AppGitOperationsUtil,
        AppGitFileOperationsUtil,
        GitOperationsUtil,
        BranchingBusinessUtil,
        DataSourceBranchUtil,
        GitConflictDetectionService,
        VersionRepository,
        FeatureAbilityFactory,
        ...(isMainImport ? [AppVersionRenameListener] : []),
      ],
      exports: [
        SourceControlProviderService,
        HTTPSAppGitUtilityService,
        GitLabAppGitUtilityService,
        BitbucketAppGitUtilityService,
        BranchingBusinessUtil,
        DataSourceBranchUtil,
        HTTPSAppGitService,
        GitOperationsUtil,
      ],
    });
  }
}
