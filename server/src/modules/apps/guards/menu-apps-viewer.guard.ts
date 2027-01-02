import {
  BadRequestException,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { WORKSPACE_STATUS } from '@modules/users/constants/lifecycle';
import { OrganizationRepository } from '@modules/organizations/repository';
import { AppsRepository } from '../repository';

/**
 * The page menu of a released app, at the app's own link. Resolves the app by slug and reads the
 * visitor's session for the app's workspace only: a signed-in member gets `request.user`; anyone
 * else (not signed in, or signed in to another workspace) gets none, and is let through only when
 * the app is public, as when opening the app itself.
 */
@Injectable()
export class MenuAppsViewerGuard extends AuthGuard('jwt') {
  constructor(
    protected readonly appRepository: AppsRepository,
    protected readonly organizationRepository: OrganizationRepository
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const app = await this.appRepository.findAppBySlug(request.params.slug);
    if (!app) throw new NotFoundException('App not found. Invalid app id');

    const organization = await this.organizationRepository.findOne({ where: { id: app.organizationId } });
    if (organization && organization.status !== WORKSPACE_STATUS.ACTIVE) {
      throw new BadRequestException('Organization is Archived');
    }

    request.tj_app = app;
    request.tj_resource_id = app.id;
    // The session counts only when it covers the app's workspace.
    request.headers['tj-workspace-id'] = app.organizationId;

    try {
      if (await super.canActivate(context)) return true;
    } catch {
      // No session for this workspace: continue as a visitor.
    }
    request.user = undefined;

    if (app.isPublic === true) return true;
    throw new UnauthorizedException();
  }
}
