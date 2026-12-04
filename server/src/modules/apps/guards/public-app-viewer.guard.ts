import { createParamDecorator, ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { User } from '@entities/user.entity';
import { App } from '@entities/app.entity';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureAbilityFactory } from '@modules/apps/ability';
import { FEATURE_KEY } from '@modules/apps/constants';

export type PublicAppViewerRequest = {
  user?: User;
  tj_app?: { id?: string; isPublic?: boolean; organizationId?: string };
  tj_public_app_viewer?: User;
};

/**
 * On a public app AppAuthGuard skips login, so a signed-in workspace member is anonymous there.
 * This resolves them anyway, best effort, into `tj_public_app_viewer` only: `request.user` stays
 * empty so permission checks behave exactly as for an anonymous visitor. Never blocks the request.
 * Only a member who could open the app if it were private counts; anyone else is a public user.
 */
@Injectable()
export class PublicAppViewerGuard extends AuthGuard('jwt') {
  constructor(private readonly abilityFactory: FeatureAbilityFactory) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PublicAppViewerRequest>();
    if (!request.tj_app?.isPublic || request.user) return true;
    try {
      // AppAuthGuard sets tj-workspace-id to the app's workspace, so JWT accepts only its members.
      const isAppWorkspaceMember =
        (await super.canActivate(context)) && request.user?.organizationId === request.tj_app.organizationId;
      if (isAppWorkspaceMember && (await this.canOpenReleasedApp(request.user, request.tj_app))) {
        request.tj_public_app_viewer = request.user;
      }
    } catch {
      // Not signed in, not a member, or no access to the app: stays a public user.
    }
    delete request.user;
    return true;
  }

  /** The released-app access check a private app runs, on a throwaway request so nothing leaks onto this one. */
  private async canOpenReleasedApp(user: User, app: PublicAppViewerRequest['tj_app']): Promise<boolean> {
    const ability = await this.abilityFactory.createAbility(
      user,
      { moduleName: MODULES.APP, features: [FEATURE_KEY.VALIDATE_RELEASED_APP_ACCESS] },
      [{ resourceType: MODULES.APP }],
      { tj_app: app, tj_resource_id: app.id }
    );
    return ability.can(FEATURE_KEY.VALIDATE_RELEASED_APP_ACCESS, App);
  }
}

/** The signed-in member PublicAppViewerGuard found on a public app, if any. */
export const PublicAppViewer = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): User | undefined =>
    ctx.switchToHttp().getRequest<PublicAppViewerRequest>().tj_public_app_viewer
);
