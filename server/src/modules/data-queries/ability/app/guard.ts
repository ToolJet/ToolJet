import { ExecutionContext, Injectable } from '@nestjs/common';
import { FeatureAbilityFactory } from '.';
import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { MODULES } from '@modules/app/constants/modules';
import { ResourceDetails } from '@modules/app/types';
import { App } from '@entities/app.entity';
import { APP_TYPES } from '@modules/apps/constants';

@Injectable()
export class FeatureAbilityGuard extends AbilityGuard {
  protected getAbilityFactory() {
    return FeatureAbilityFactory;
  }

  protected getSubjectType() {
    return App;
  }

  private getAppResourceType(): MODULES {
    const appResource: App = this.getResourceObject();
    switch (appResource.type) {
      case APP_TYPES.MODULE:
        return MODULES.MODULES;
      case APP_TYPES.WORKFLOW:
        return MODULES.WORKFLOWS;
      default:
        return MODULES.APP;
    }
  }
  protected getResource(): ResourceDetails | ResourceDetails[] {
    const appResource: MODULES = this.getAppResourceType();
    return [
      {
        resourceType: appResource,
      },
      {
        resourceType: MODULES.GLOBAL_DATA_SOURCE,
      },
      // A module query can also be run through an app that embeds the module, so resolve the
      // app bucket too (see defineDataQueryAppAbility). Order matters: resource[0] picks the ability.
      ...(appResource === MODULES.MODULES ? [{ resourceType: MODULES.APP }] : []),
    ];
  }

  protected forwardAbility(): boolean {
    return true;
  }

  // The data source guard runs next and overwrites tj_ability; keep the app's own decision.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowed = await super.canActivate(context);
    const request = context.switchToHttp().getRequest();
    request.tj_app_ability = request.tj_ability;
    return allowed;
  }
}
