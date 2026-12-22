import {
  ExecutionContext,
  Injectable,
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { WORKSPACE_STATUS } from '@modules/users/constants/lifecycle';
import { OrganizationRepository } from '@modules/organizations/repository';
import { AppsRepository } from '@modules/apps/repository';
import { TransactionLogger } from '@modules/logging/service';
import { APP_TYPES } from '@modules/apps/constants';
import { App } from '@entities/app.entity';
import { DataQueryRepository } from '../repository';

@Injectable()
export class QueryAuthGuard extends AuthGuard('jwt') {
  // This guard will allow access for unauthenticated user if the app is public
  constructor(
    private readonly organizationRepository: OrganizationRepository,
    private readonly appRepository: AppsRepository,
    private readonly dataQueryRepository: DataQueryRepository,
    private readonly transactionLogger: TransactionLogger
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<any> {
    const request = context.switchToHttp().getRequest();
    const { id } = request.params;

    try {
      // Check if either id is provided, otherwise throw BadRequestException
      if (!id) {
        throw new BadRequestException();
      }

      // findByDataQuery already overlays the canonical is_public for non-workflows
      // via AppsRepository.resolveMetadataVersion (workflows keep is_public on apps.*).
      const app = await this.appRepository.findByDataQuery(id);

      if (!app) {
        throw new BadRequestException();
      }

      const organization = await this.organizationRepository.getSingleOrganizationWithId(app?.organizationId);
      if (organization && organization.status !== WORKSPACE_STATUS.ACTIVE) {
        throw new BadRequestException('Organization is Archived');
      }

      request.tj_app = app;
      request.tj_resource_id = app.id;

      // The viewer route serves the RELEASED version of a front-end app and nothing else, whoever
      // calls it. A draft, an older release, or any query of an app with no release is previewed
      // through the builder routes (RUN_EDITOR / PREVIEW), which check the caller's edit access.
      // Workflows and modules keep their own rules below.
      const inReleasedVersion = app.type !== APP_TYPES.FRONT_END || (await this.isQueryInReleasedVersion(id, app));

      if (!inReleasedVersion) {
        try {
          await super.canActivate(context);
        } catch {
          throw new UnauthorizedException(
            JSON.stringify({
              message:
                app.isPublic === true ? 'App is not released yet' : 'Authentication is required to access this app.',
            })
          );
        }
        // Keep the workspace-boundary rejection ahead of the release rejection.
        this.validateUserBelongsToAppOrg(request, app);
        throw new ForbiddenException(
          JSON.stringify({
            message: 'Only the released version of an app can be run from the app viewer.',
          })
        );
      }

      if (app.isPublic === true) {
        // No need to do user validation
        this.organizationRepository.touchLastAccessedAt(app.organizationId);
        return true;
      }

      if (app.type === APP_TYPES.MODULE) {
        // Module queries require authentication unless the module is embedded in a public parent app.
        let authed: boolean;
        try {
          authed = (await super.canActivate(context)) as boolean;
        } catch {
          // If the module is embedded in a public parent app, allow access and mark the module app as public
          const parentApp = await this.dataQueryRepository.findPublicParentAppForModuleQuery(app.id, id);
          if (parentApp) {
            app.isPublic = true;
            return true;
          }
          // If the module is not embedded in a public parent app, throw an unauthorized exception
          throw new UnauthorizedException(
            JSON.stringify({
              message: 'Authentication is required to access this app.',
            })
          );
        }
        // Reject modules outside the caller's workspace.
        this.validateUserBelongsToAppOrg(request, app);
        // A module has no viewer permissions of its own: the data-query ability lets a signed-in user
        // run its queries only through a released app embedding it, a public one or one they can view.
        request.tj_module_parent_apps = await this.dataQueryRepository.findParentAppsForModuleQuery(app.id, id);
        return authed;
      }
      // Throw a custom exception if the app is not public
      let authed: boolean;
      try {
        authed = (await super.canActivate(context)) as boolean;
      } catch {
        throw new UnauthorizedException(
          JSON.stringify({
            message: 'Authentication is required to access this app.',
          })
        );
      }
      // Reject apps outside the caller's workspace.
      this.validateUserBelongsToAppOrg(request, app);
      return authed;
    } finally {
      this.transactionLogger.log(`QueryAuthGuard completed at ${new Date().toISOString()} for app id ${id}`);
    }
  }

  // True only when the query belongs to the app's released version (apps.current_version_id).
  private async isQueryInReleasedVersion(dataQueryId: string, app: App): Promise<boolean> {
    if (!app.currentVersionId) {
      return false;
    }
    return this.dataQueryRepository.isQueryInVersion(dataQueryId, app.currentVersionId);
  }

  // Rejects a request whose caller does not belong to the app's workspace.
  private validateUserBelongsToAppOrg(
    request: { user?: { organizationId?: string } },
    app: { organizationId?: string }
  ) {
    const user = request.user;
    if (!user || !app?.organizationId || user.organizationId !== app.organizationId) {
      throw new UnauthorizedException(
        JSON.stringify({
          message: 'You do not have permission to access this resource.',
        })
      );
    }
  }
}
