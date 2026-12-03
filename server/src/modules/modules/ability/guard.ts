import { BadRequestException, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { In } from 'typeorm';
import { FeatureAbilityFactory, requestedModuleIds } from '.';
import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { ResourceDetails } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';
import { App } from '@entities/app.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { FEATURE_KEY } from '../constants';

/** Features whose body names existing modules by id (`app: [{ id }]`). */
const FEATURES_NAMING_MODULES: string[] = [FEATURE_KEY.EXPORT_MODULE, FEATURE_KEY.CLONE_MODULE];

@Injectable()
export class FeatureAbilityGuard extends AbilityGuard {
  // /modules routes act on modules only; any other app type is reported as not found.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const targetApp: App | undefined = request.tj_app;
    if (targetApp && targetApp.type !== APP_TYPES.MODULE) {
      throw new NotFoundException('Module not found');
    }

    const features = [].concat(this.reflector.get<string | string[]>('tjFeatureId', context.getHandler()) ?? []);
    const namesModules = features.some((feature) => FEATURES_NAMING_MODULES.includes(feature));
    const appIds = namesModules ? [...new Set(requestedModuleIds(request.body))] : [];
    const organizationId = request.user?.organizationId;
    request.tj_requested_module_ids = [];

    if (namesModules && !appIds.length) {
      throw new BadRequestException('At least one module id is required');
    }

    if (appIds.length && organizationId) {
      const modules = await this.dataSource.getRepository(App).find({
        where: { id: In(appIds), organizationId, type: APP_TYPES.MODULE },
        select: ['id'],
      });
      if (modules.length !== appIds.length) {
        throw new NotFoundException('Module not found');
      }
      request.tj_requested_module_ids = modules.map((module) => module.id);
    }

    return super.canActivate(context);
  }

  protected getResource(): ResourceDetails {
    return {
      resourceType: MODULES.MODULES,
    };
  }

  protected getAbilityFactory() {
    return FeatureAbilityFactory;
  }

  protected getSubjectType() {
    return App;
  }
}
