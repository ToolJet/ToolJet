import { DynamicModule } from '@nestjs/common';
import { SubModule } from '@modules/app/sub-module';
import { FeatureAbilityFactory } from './ability';
import { CommentThreadsRepository } from './repository';
import { CommentsController } from './controller';

export class CommentsModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport: boolean = false): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    return this.cacheModule(cacheKey, {
      module: CommentsModule,
      providers: [CommentThreadsRepository, FeatureAbilityFactory],
      controllers: isMainImport ? [CommentsController] : [],
      exports: [],
    });
  }
}
