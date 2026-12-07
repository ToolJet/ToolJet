import { DynamicModule } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { AppsRepository } from '@modules/apps/repository';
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

    return this.cacheModule(cacheKey, {
      module: CommentsModule,
      // AppsRepository: ValidAppGuard on the routes of an app.
      providers: [CommentsService, CommentThreadsRepository, FeatureAbilityFactory, AppsRepository],
      controllers: isMainImport ? [CommentsController] : [],
      exports: [],
    });
  }
}
