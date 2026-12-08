import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';
import { dbTransactionWrap } from '@helpers/database.helper';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { OrganizationUser } from '@entities/organization_user.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureAbilityFactory as AppAbilityFactory } from '@modules/apps/ability';
import { hasFolderEditPermission } from '@modules/apps/ability/folder-edit-permission';
import { APP_TYPES, FEATURE_KEY } from '@modules/apps/constants';
import { USER_STATUS, WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import type { SocketPrincipal } from '@modules/session/util.service';

// Same mapping as the apps FeatureAbilityGuard.
const RESOURCE_TYPE_BY_APP_TYPE: Record<string, MODULES> = {
  [APP_TYPES.FRONT_END]: MODULES.APP,
  [APP_TYPES.MODULE]: MODULES.MODULES,
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOWS,
};

/** `edit`: may change the app. `read`: may open its builder read-only (a module shared to build with). */
export type CollaborationAccess = 'edit' | 'read';

/**
 * Who may join an app's live editing channels (Yjs document, editor events): exactly who may open its
 * builder - the editor's access check (`AppsService.validatePrivateAppAccess` with access_type=edit).
 * The app id comes from the client, so the app's workspace must also be one the session authenticated.
 */
@Injectable()
export class CollaborationAccessService {
  constructor(private readonly abilityService: AbilityService) {}

  async getAccess(principal: SocketPrincipal, appId: string): Promise<CollaborationAccess | null> {
    if (!appId || !isUUID(appId)) return null;

    return dbTransactionWrap(async (manager: EntityManager) => {
      const app = await manager.findOne(App, {
        where: { id: appId },
        select: ['id', 'organizationId', 'type', 'userId'],
      });
      if (!app || !principal.organizationIds.includes(app.organizationId)) return null;

      const isActiveMember = await manager.existsBy(OrganizationUser, {
        userId: principal.userId,
        organizationId: app.organizationId,
        status: WORKSPACE_USER_STATUS.ACTIVE,
      });
      if (!isActiveMember) return null;

      const user = await manager.findOne(User, { where: { id: principal.userId, status: USER_STATUS.ACTIVE } });
      if (!user) return null;
      user.organizationId = app.organizationId;

      const resourceType = RESOURCE_TYPE_BY_APP_TYPE[app.type] ?? MODULES.APP;
      const ability = await new AppAbilityFactory(this.abilityService).createAbility(
        user,
        { moduleName: MODULES.APP, features: [FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS] },
        [{ resourceType }],
        { tj_resource_id: app.id, tj_app: app }
      );
      if (ability.can(FEATURE_KEY.UPDATE, App, app.id)) return 'edit';
      if (await hasFolderEditPermission(this.abilityService, manager, app.id, user, app.type)) return 'edit';

      // Build-with: a module shared to view opens in its builder read-only. End users also see modules,
      // but cannot open the builder (no VALIDATE_PRIVATE_APP_ACCESS).
      const canOpenModuleBuilderReadOnly =
        app.type === APP_TYPES.MODULE &&
        ability.can(FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS, App, app.id) &&
        ability.can(FEATURE_KEY.GET_BY_SLUG, App, app.id);
      return canOpenModuleBuilderReadOnly ? 'read' : null;
    });
  }
}
