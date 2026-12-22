import {
  Injectable,
  CanActivate,
  ExecutionContext,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { User } from '@entities/user.entity';
import { VersionRepository } from '@modules/versions/repository';
import { AppsRepository } from '@modules/apps/repository';
import { TransactionLogger } from '@modules/logging/service';
import { AppVersionStatus } from '@entities/app_version.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { DataQueryRepository } from '../repository';

@Injectable()
export class ValidateQueryAppGuard implements CanActivate {
  constructor(
    private readonly versionRepository: VersionRepository,
    private readonly appsRepository: AppsRepository,
    private readonly transactionLogger: TransactionLogger,
    private readonly dataQueryRepository: DataQueryRepository
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const startTime = Date.now();
    try {
      const request = context.switchToHttp().getRequest();
      const { id, versionId } = request.params;
      const appId = request.body?.app_id;
      const user: User = request.user;
      // user.branchId (resolved in the JWT strategy) so metadata overlay reflects the caller's active branch.
      const branchId = user?.branchId || undefined;

      if (!id && !versionId && !appId) {
        throw new BadRequestException();
      }

      // User is mandatory
      if (!user) {
        throw new ForbiddenException();
      }
      // A URL that names both takes a query of that version. A query that no longer exists falls through, since an
      // AI-edit snapshot run can target a deleted one.
      if (id && versionId) {
        const query = await this.dataQueryRepository.getOneById(id);
        if (query && query.appVersionId !== versionId) {
          throw new NotFoundException('Data query not found');
        }
      }

      let app;
      if (id) {
        app = await this.appsRepository.findByDataQuery(id, user?.organizationId, versionId);
      }
      if (!app && appId) {
        // workflow-node has no :versionId; the version in the body must belong to this app too.
        app = await this.appsRepository.findById(
          appId,
          user?.organizationId,
          versionId ?? request.body?.app_version_id,
          branchId
        );
      }
      if (!app && versionId) {
        app = await this.versionRepository.findAppFromVersion(versionId, user?.organizationId);
      }

      // If app is not found, throw NotFoundException
      if (!app) {
        throw new NotFoundException('App not found');
      }

      // Attach the found app to the request
      request.tj_app = app;
      request.tj_resource_id = app.id;
      // Whether the targeted version is a saved one (published, or the released one) rather than a draft that is
      // still being edited. Users without edit access may run queries only of a saved version (see the ability).
      request.tj_version_is_saved = false;
      if (versionId) {
        const version = await this.versionRepository.findById(versionId, app.id);
        request.tj_version_is_saved =
          !!version && (version.status === AppVersionStatus.PUBLISHED || app.currentVersionId === version.id);
      }
      // A module has no viewer permissions of its own: previewing an app that embeds it runs its queries here, so
      // the ability needs those apps. Previews need view access to the app, so a public app grants nothing here.
      if (id && app.type === APP_TYPES.MODULE) {
        const parentIds = await this.dataQueryRepository.findPreviewParentAppsForModuleQuery(app.id, id);
        request.tj_module_parent_apps = parentIds.map((parentId) => ({ id: parentId, isPublic: false }));
      }

      // Return true to allow the request to proceed
      return true;
    } finally {
      // Any cleanup logic if needed
      this.transactionLogger.log(
        `ValidateQueryAppGuard completed at ${new Date().toISOString()} after ${Date.now() - startTime}ms`
      );
    }
  }
}
