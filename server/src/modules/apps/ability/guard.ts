import { Injectable } from '@nestjs/common';
import { FeatureAbilityFactory } from '.';
import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { App } from '@entities/app.entity';
import { ResourceDetails } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '../constants';

@Injectable()
export class FeatureAbilityGuard extends AbilityGuard {
  // Read the app from the request, not the singleton's instance field: another request can overwrite
  // the field while this one awaits in canActivate, which drops the resource type and its permissions.
  protected getResource(request?: any): ResourceDetails {
    const resource = request?.tj_app;
    switch (resource?.type) {
      case APP_TYPES.FRONT_END:
        return {
          resourceType: MODULES.APP,
        };
      case APP_TYPES.MODULE:
        return {
          resourceType: MODULES.MODULES,
        };
      case APP_TYPES.WORKFLOW:
        return {
          resourceType: MODULES.WORKFLOWS,
        };
      default:
        return null;
    }
  }
  protected getAbilityFactory() {
    return FeatureAbilityFactory;
  }

  protected getSubjectType() {
    return App;
  }

  protected forwardAbility(): boolean {
    return true;
  }
}
