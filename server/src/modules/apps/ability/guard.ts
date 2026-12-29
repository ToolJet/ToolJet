import { Injectable } from '@nestjs/common';
import { FeatureAbilityFactory } from '.';
import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { App } from '@entities/app.entity';
import { ResourceDetails } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '../constants';
import { listPermissionResources } from '@modules/folder-apps/ability';

abstract class AppAbilityGuard extends AbilityGuard {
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

@Injectable()
export class FeatureAbilityGuard extends AppAbilityGuard {
  protected getResource(): ResourceDetails {
    const resource = this.getResourceObject();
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
}

@Injectable()
export class DashboardReadAbilityGuard extends AppAbilityGuard {
  protected getResource(request?: { query?: { type?: APP_TYPES } }): ResourceDetails[] {
    return listPermissionResources(request?.query?.type);
  }
}
