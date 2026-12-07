import { DynamicModule, Provider } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { getImportPath, TOOLJET_EDITIONS } from '@modules/app/constants';
import { getTooljetEdition } from '@helpers/utils.helper';
import { AppsRepository } from '@modules/apps/repository';
import { NotificationsModule } from '@modules/notifications/module';
import { FeatureAbilityFactory } from './ability';
import { CommentThreadsRepository } from './repository';

export class CommentsModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { CommentsController, CommentsService } = await this.getProviders(configs, 'comments', [
      'controller',
      'service',
    ]);
    // AppsRepository: ValidAppGuard on the routes of an app.
    const providers: Provider[] = [CommentsService, CommentThreadsRepository, FeatureAbilityFactory, AppsRepository];
    const imports: NonNullable<DynamicModule['imports']> = [];

    const edition = getTooljetEdition();
    if (edition === TOOLJET_EDITIONS.EE || edition === TOOLJET_EDITIONS.Cloud) {
      const importPath = await getImportPath(configs?.IS_GET_CONTEXT);
      const { CommentNotifier } = await import(`${importPath}/comments/notifier`);
      const { CommentAccess } = await import(`${importPath}/comments/access`);
      providers.push(CommentNotifier, CommentAccess);
      imports.push(await NotificationsModule.register(configs));
    }

    return this.cacheModule(cacheKey, {
      module: CommentsModule,
      imports,
      providers,
      controllers: isMainImport ? [CommentsController] : [],
      exports: [],
    });
  }
}
