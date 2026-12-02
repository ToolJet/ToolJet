import { ExecutionContext, Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { FeatureAbilityFactory } from '.';
import { AbilityGuard } from '@modules/app/guards/ability.guard';
import { ResourceDetails } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';
import { App } from '@entities/app.entity';
import { APP_TYPES } from '@modules/apps/constants';

// Export sends `app` as a list of `{ id }`; other module routes (e.g. PUT /modules/:id)
// send a single app object, which carries no export ids.
export const exportAppIdsFromBody = (body: unknown): string[] => {
  const app = (body as { app?: unknown } | null | undefined)?.app;
  if (!Array.isArray(app)) return [];
  return app
    .map((entry) => (entry as { id?: unknown } | null)?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
};

@Injectable()
export class FeatureAbilityGuard extends AbilityGuard {
  // Export takes ids from the body, so resolve which of them are modules in the caller's workspace.
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const appIds = exportAppIdsFromBody(request.body);
    const organizationId = request.user?.organizationId;
    request.tj_export_module_ids = [];

    if (appIds.length && organizationId) {
      const modules = await this.dataSource.getRepository(App).find({
        where: { id: In(appIds), organizationId, type: APP_TYPES.MODULE },
        select: ['id'],
      });
      request.tj_export_module_ids = modules.map((module) => module.id);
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
