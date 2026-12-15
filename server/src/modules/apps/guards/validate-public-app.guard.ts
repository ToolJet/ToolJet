import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { isPublicAppAllowed } from '../public-app-plan';

@Injectable()
export class ValidatePublicAppGuard implements CanActivate {
  constructor(protected readonly licenseTermsService: LicenseTermsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const app = request.tj_app;

    if (!app?.isPublic) {
      return true;
    }

    if (!(await isPublicAppAllowed(this.licenseTermsService, app.organizationId))) {
      throw new ForbiddenException('public-app-plan-restricted');
    }

    return true;
  }
}
