import { DynamicModule } from '@nestjs/common';
import { UserRepository } from '@modules/users/repositories/repository';
import { FilesRepository } from '@modules/files/repository';
import { FeatureAbilityFactory } from './ability';
import { AnimatedPngWorker, animatedPngWorker } from './animated-png-worker';
import { SubModule } from '@modules/app/sub-module';
import { TotpUtilService } from '@modules/auth/mfa/totp-util.service';
import { UserMfaRepository } from '@modules/auth/mfa/repository';
import { InstanceSettingsModule } from '@modules/instance-settings/module';

export class ProfileModule extends SubModule {
  static async register(configs?: { IS_GET_CONTEXT: boolean }, isMainImport?: boolean): Promise<DynamicModule> {
    const cacheKey = this.buildCacheKey(configs, isMainImport);
    const cached = this.getCachedModule(cacheKey);
    if (cached) return cached;

    const { ProfileService, ProfileController, ProfileUtilService } = await this.getProviders(configs, 'profile', [
      'service',
      'controller',
      'util.service',
    ]);

    return this.cacheModule(cacheKey, {
      module: ProfileModule,
      imports: [await InstanceSettingsModule.register(configs)],
      providers: [
        FilesRepository,
        UserRepository,
        ProfileService,
        { provide: AnimatedPngWorker, useValue: animatedPngWorker },
        ProfileUtilService,
        FeatureAbilityFactory,
        TotpUtilService,
        UserMfaRepository,
      ],
      controllers: isMainImport ? [ProfileController] : [],
      exports: [ProfileUtilService],
    });
  }
}
