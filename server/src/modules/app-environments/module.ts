import { DynamicModule } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FeatureAbilityFactory } from './ability';
import { SubModule } from '@modules/app/sub-module';
import { NotificationsModule } from '@modules/notifications/module';
import { TJDB_ENV_SEED_QUEUE } from './constants';

export class AppEnvironmentsModule extends SubModule {
  static async register(configs: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const {
      AppEnvironmentsController,
      AppEnvironmentService,
      AppEnvironmentUtilService,
      TjdbEnvSeedQueueService,
      TjdbEnvSeedProcessor,
    } = await this.getProviders(configs, 'app-environments', [
      'controller',
      'service',
      'util.service',
      'tjdb-env-seed-queue.service',
      'tjdb-env-seed.processor',
    ]);

    return this.cacheModule(cacheKey, {
      module: AppEnvironmentsModule,
      imports: [BullModule.registerQueue({ name: TJDB_ENV_SEED_QUEUE }), await NotificationsModule.register(configs)],
      controllers: isMainImport ? [AppEnvironmentsController] : [],
      providers: [
        AppEnvironmentService,
        AppEnvironmentUtilService,
        TjdbEnvSeedQueueService,
        FeatureAbilityFactory,
        ...(isMainImport && process.env.WORKER === 'true' ? [TjdbEnvSeedProcessor] : []),
      ],
      exports: [AppEnvironmentUtilService],
    });
  }
}
